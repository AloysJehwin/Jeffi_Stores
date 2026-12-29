import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// A custom design's money and stages over stand-ins: the revisions table (each change a compare-and-set, as store.ts
// does it in SQL), the AI wallet and its holds (the real runPaidGeneration and settleHold run on them) and the
// background jobs, which a test runs, drops or leaves hanging to play a process that dies.

const w = vi.hoisted(() => ({ balance: 1000, currency: 'INR', ledger: new Map<string, number>(), holds: new Map<string, Record<string, any>>(), usage: [] as { price: number; walletRef: string }[] }))
const prices = vi.hoisted(() => ({ now: { amount: 199, currency: 'INR' } as { amount: number; currency: string } | null }))
const q = vi.hoisted(() => ({ jobs: [] as (() => Promise<unknown>)[], errors: [] as unknown[] }))
const engine = vi.hoisted(() => ({ openings: vi.fn(), rest: vi.fn(), look: vi.fn(), changes: vi.fn() }))
const apply = vi.hoisted(() => vi.fn())
const keep = vi.hoisted(() => vi.fn())
const site = vi.hoisted(() => ({ id: '5a5a5a5a-0000-4000-8000-000000000001', content: { wishes: [{ from: 'call', text: 'Warm, and quick to book a table', at: '2026-12-28T09:00:00Z' }] } }) as any)

const db = vi.hoisted(() => {
  const rows: Record<string, any>[] = []
  const clock = { now: 0 }
  const die: { before?: (m: any) => boolean; after?: (m: any) => boolean } = {}
  const live = (r: any) => !!r.workerId && clock.now - r.workerAt < 600_000
  const statusOf = (s: string) => (s === 'ready' ? 'ready' : s === 'taken' ? 'published' : s === 'failed' || s === 'dropped' ? 'discarded' : 'building')
  const at = () => new Date(clock.now).toISOString()
  const view = (r: any) => structuredClone({ ...r, working: live(r) })
  const find = (id: string) => rows.find(r => r.id === id && r.kind === 'custom')
  const never = () => new Promise<never>(() => {})
  const isOpen = (r: any) => ['building', 'ready', 'failed'].includes(r.status)
  let seq = 0
  const api = {
    getCustom: async (id: string) => (find(id) ? view(find(id)) : null),
    latestCustom: async (siteId: string) => {
      const r = rows.filter(x => x.siteId === siteId && x.kind === 'custom').at(-1)
      return r ? view(r) : null
    },
    insertCustom: async (i: any) => {
      for (const r of rows) if (r.siteId === i.siteId && r.kind === 'redesign' && isOpen(r)) r.status = 'discarded'
      if (rows.some(r => r.siteId === i.siteId && isOpen(r))) return null
      const id = `c0000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`
      rows.push({ id, kind: 'custom', siteId: i.siteId, ownerId: i.ownerId, tenantId: i.tenantId, stage: 'wishes', status: 'building', wishes: i.wishes, custom: {}, page: null, theme: null, business: null, content: null, studio: null, prior: null, chargeRef: null, charged: null, refundedAt: null, attempts: 0, workerId: null, workerAt: null, spentInr: 0, error: null, createdAt: at(), updatedAt: at(), readyAt: null })
      return id
    },
    saveWishes: async (id: string, wishes: unknown) => {
      const r = find(id)
      if (!r || r.stage !== 'wishes') return null
      r.wishes = wishes
      return view(r)
    },
    move: async (id: string, m: any) => {
      if (die.before?.(m)) return never()
      const r = find(id)
      if (!r || !m.from.includes(r.stage)) return null
      if (m.by === 'free' ? live(r) : m.by !== 'any' && r.workerId !== m.by) return null
      if (m.to) r.stage = m.to
      const status = m.status === undefined ? (m.to ? statusOf(m.to) : null) : m.status
      if (status) r.status = status
      if (m.worker !== undefined) Object.assign(r, { workerId: m.worker, workerAt: m.worker ? clock.now : null })
      if (m.attempts === 'first') r.attempts = 1
      if (m.attempts === 'next') r.attempts += 1
      if (m.attempts === 'undo') r.attempts = Math.max(0, r.attempts - 1)
      const { custom, ready, ...fields } = m.set ?? {}
      if (custom) r.custom = { ...r.custom, ...structuredClone(custom) }
      for (const [k, v] of Object.entries(fields)) if (v !== undefined) r[k] = v
      if (ready) r.readyAt ??= at()
      r.updatedAt = at()
      const out = view(r)
      return die.after?.(m) ? never() : out
    },
    heartbeat: async (id: string, worker: string) => {
      const r = find(id)
      if (!r || r.workerId !== worker) return false
      r.workerAt = clock.now
      return true
    },
    addCustomSpend: async (id: string, inr: number) => {
      const r = find(id)
      if (r && inr > 0) r.spentInr = Math.round((r.spentInr + inr) * 10_000) / 10_000
    },
    markRefunded: async (id: string) => {
      const r = find(id)
      if (!r || r.refundedAt || !(r.charged?.amount > 0)) return false
      r.refundedAt = at()
      return true
    },
    keepPrior: async () => true,
  }
  return { rows, clock, die, api }
})

// ai_wallet_holds and ai_usage, for the hold helpers and the charge rows.
const sql = vi.hoisted(() => (text: string, p: any[] = []) => {
  const key = `${p[0]}|${p[1]}`
  const h = w.holds.get(key)
  const res = (rows: unknown[] = []) => ({ rows, rowCount: rows.length })
  if (text.startsWith('INSERT INTO ai_wallet_holds')) {
    w.holds.set(key, { cap_inr: String(p[2]), margin: String(p[3]), usage_db: p[5], cost_inr: '0', settled_by: null, charged_inr: null })
    return res([{}])
  }
  if (text.includes('FOR UPDATE') || text.startsWith('SELECT settled_by, charged_inr, usage_db')) return res(h ? [{ ...h }] : [])
  if (text.includes('SET settled_at')) return res([Object.assign(h!, { settled_by: p[2], charged_inr: String(p[3]), cost_inr: String(p[4]) })])
  if (text.includes('INSERT INTO ai_usage')) {
    w.usage.push(p.length === 4 ? { price: Number(p[1]), walletRef: p[2] } : { price: Number(p[0]), walletRef: p[1] })
    return res([{}])
  }
  throw new Error(`unexpected SQL: ${text}`)
})

vi.mock('@controller/lib/showcase-custom/store', () => db.api)
vi.mock('@controller/lib/showcase-custom/engine', () => ({ customEngine: engine }))
vi.mock('@controller/lib/showcase-custom/apply', () => ({ applyDesign: apply, keepShowing: keep }))
vi.mock('@/lib/shared/after-response', () => ({ afterResponse: vi.fn(async (job: () => Promise<unknown>) => void q.jobs.push(job)) }))
vi.mock('@/lib/showcase/store', () => ({ getShowcaseById: vi.fn(async () => site), updateShowcase: vi.fn() }))
vi.mock('@/lib/showcase/workspace', () => ({ ensureShowcaseWorkspace: vi.fn(async () => '11111111-1111-4111-8111-111111111111') }))
vi.mock('@controller/lib/showcase/billing', () => ({ showcaseWalletTenant: vi.fn(async () => '11111111-1111-4111-8111-111111111111') }))
vi.mock('@controller/lib/showcase-builder/build', () => ({ WALLET_URL: '/dashboard/wallet' }))
vi.mock('@controller/lib/site-studio/http', () => ({ studioAiAvailable: vi.fn(async () => true) }))
vi.mock('@/lib/site/ai-status', () => ({ siteAiKnownDown: vi.fn(() => false) }))
vi.mock('@/lib/ai/billing', () => ({ runPlatformFunded: (_l: string, _b: number, fn: () => Promise<unknown>) => fn() }))
vi.mock('@/lib/billing/margins', () => ({ loadMargins: async () => ({ ai: 200, shipping: 40 }), marginFactor: (k: string) => (k === 'ai' ? 3 : 1.4) }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ resolveTenant: vi.fn(async () => null), runWithTenantContext: (_c: unknown, fn: () => unknown) => fn() }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: async (t: string, p: any[]) => sql(t, p) }), lookupTenantContextById: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(async (t: string, p: any[]) => sql(t, p)) }))
vi.mock('@jeffi/wallet', () => ({
  trueUp: vi.fn(),
  controlPlanePool: () => ({ query: async (t: string, p: any[]) => sql(t, p) }),
  walletTx: async (fn: (c: unknown) => Promise<unknown>) => fn({ query: async (t: string, p: any[]) => sql(t, p) }),
  debitIn: async (_c: unknown, o: any) => {
    if (w.ledger.has(o.externalRef)) return { ok: true, charged: false, balance: w.balance }
    if (w.balance < o.amountInr) return { ok: false, balance: w.balance, needed: o.amountInr - w.balance }
    w.balance -= o.amountInr
    w.ledger.set(o.externalRef, -o.amountInr)
    return { ok: true, charged: true, balance: w.balance }
  },
  trueUpIn: async (_c: unknown, o: any) => {
    w.balance += -(w.ledger.get(o.externalRef) ?? 0) - o.amountInr
    w.ledger.set(o.externalRef, -o.amountInr)
  },
}))
vi.mock('@controller/lib/showcase-custom/price', async orig => ({ ...(await orig<object>()), customPrice: vi.fn(async () => prices.now) }))
vi.mock('@/lib/payments/wallet', () => ({
  getWalletBalance: vi.fn(async () => ({ balance: w.balance, minBalance: 0, currency: w.currency, unlimited: false })),
  walletCanPay: vi.fn(async (_t: string, amount: number) => ({ ok: w.balance >= amount, balance: w.balance, floor: 0, unlimited: false, shortInr: Math.max(0, amount - w.balance) })),
  creditWallet: vi.fn(async (o: any) => {
    if (w.ledger.has(o.externalRef)) return { ok: true, credited: false, balance: w.balance }
    w.ledger.set(o.externalRef, o.amountInr)
    w.balance += o.amountInr
    return { ok: true, credited: true, balance: w.balance }
  }),
}))

import { askChanges, chooseOpening, confirmCustom, customState, goBackToOld, priceFor, saveCustomWishes, startCustom, useNewDesign } from '@controller/lib/showcase-custom/flow'
import { holdBudget, refundOnce } from '@controller/lib/showcase-custom/money'
import { resumeStage } from '@controller/lib/showcase-custom/worker'
import { meterAiCost, metered } from '@/lib/ai/cost-meter'
import { walletCanPay } from '@/lib/payments/wallet'
import { wishesFromCall } from '@controller/lib/showcase-custom/wishes'

const INR = { amount: 199, currency: 'INR' }

const OWNER = { id: '0a0a0a0a-0000-4000-8000-000000000002' } as any
const OPENING = (name: string) => ({ name, idea: `${name} idea`, direction: {}, theme: {}, page: { blocks: [] } })
const MADE = { page: { blocks: [] }, theme: {}, business: {}, content: {}, studio: {} }
const hang = () => new Promise<never>(() => {})
const latest = () => db.rows.at(-1)!
const later = () => void (db.clock.now += 11 * 60_000)
const paidRows = () => w.usage.filter(u => u.price > 0)

/** Runs every queued job and what it queues; a job that hangs is a process that died. */
async function drain() {
  for (let i = 0; i < 25; i++) {
    while (q.jobs.length) void q.jobs.shift()!().catch(e => q.errors.push(e))
    await new Promise(r => setImmediate(r))
  }
}
async function toChoose() {
  await startCustom(OWNER, site)
  expect(await confirmCustom(site, INR)).toMatchObject({ ok: true })
  await drain()
}
async function toReady() {
  await toChoose()
  await chooseOpening(site, 0)
  await drain()
  expect(latest().stage).toBe('ready')
}

beforeEach(() => {
  vi.clearAllMocks()
  db.rows.length = 0
  db.clock.now = Date.parse('2026-12-29T10:00:00Z')
  db.die.before = db.die.after = undefined
  Object.assign(w, { balance: 1000, currency: 'INR' })
  prices.now = { ...INR }
  w.ledger.clear()
  w.holds.clear()
  w.usage.length = 0
  q.jobs.length = q.errors.length = 0
  process.env.SHOWCASE_CUSTOM_DESIGN = 'on'
  delete process.env.SHOWCASE_CUSTOM_BUDGET_INR
  for (const f of [...Object.values(engine), apply, keep]) f.mockReset()
  engine.openings.mockImplementation(async () => (meterAiCost(18), { openings: [OPENING('Warm'), OPENING('Bold')], brief: {}, plan: {}, answers: {} }))
  engine.rest.mockImplementation(async () => (meterAiCost(55), MADE))
  engine.look.mockImplementation(async () => (meterAiCost(15), { page: null, look: { checked: 'code', findings: [], repaired: [], at: '2026-12-29T10:00:00Z' } }))
  engine.changes.mockImplementation(async () => (meterAiCost(16), { page: { blocks: [] } }))
  apply.mockResolvedValue({ ok: true, site })
})

afterEach(() => {
  expect(q.errors).toEqual([])
  delete process.env.SHOWCASE_CUSTOM_DESIGN
})

describe('custom design: money and stages', () => {
  it('does nothing while its switch is off, and a design caught by it waits', async () => {
    delete process.env.SHOWCASE_CUSTOM_DESIGN
    for (const r of [await startCustom(OWNER, site), await customState(site), await confirmCustom(site, INR)]) expect(r).toMatchObject({ ok: false, status: 404, code: 'off' })
    expect(db.rows).toHaveLength(0)

    process.env.SHOWCASE_CUSTOM_DESIGN = 'on'
    await toChoose()
    await chooseOpening(site, 0)
    process.env.SHOWCASE_CUSTOM_DESIGN = 'off'
    await drain()
    later()
    expect(await resumeStage((await db.api.latestCustom(site.id))!)).toBe(false)
    expect(engine.rest).not.toHaveBeenCalled()
    expect(latest().stage).toBe('building')

    process.env.SHOWCASE_CUSTOM_DESIGN = 'on'
    await customState(site)
    await drain()
    expect(latest()).toMatchObject({ stage: 'ready', charged: INR })
  })

  it('starts once for two clicks, with the wishes said on the call filled in', async () => {
    const [a, b] = await Promise.all([startCustom(OWNER, site), startCustom(OWNER, site)])
    expect(db.rows).toHaveLength(1)
    expect(a).toMatchObject({ ok: true, design: { id: latest().id } })
    expect(b).toMatchObject({ ok: true, design: { id: latest().id } })
    expect(latest().wishes.text).toContain('quick to book')
    expect(await saveCustomWishes(site, { text: 'A calm page for a made-up tea room', looks: ['editorial'] })).toMatchObject({ ok: true })
    expect(latest().wishes).toMatchObject({ text: 'A calm page for a made-up tea room', looks: ['editorial'] })
  })

  it('takes the price once for two confirms at once, and only when both openings are there', async () => {
    await startCustom(OWNER, site)
    const results = await Promise.all([confirmCustom(site, INR), confirmCustom(site, INR)])
    expect(results.filter(r => r.ok)).toHaveLength(1)
    expect(results.find(r => !r.ok)).toMatchObject({ status: 409, code: 'busy' })
    await drain()
    expect(latest()).toMatchObject({ stage: 'choose', charged: INR, spentInr: 18 })
    expect(latest().custom.openings).toHaveLength(2)
    expect(engine.openings).toHaveBeenCalledTimes(1)
    expect(w.balance).toBe(801)
    expect(paidRows()).toEqual([{ price: 199, walletRef: `aigen:showcase-custom:${latest().id}:1` }])
    expect(await confirmCustom(site, INR)).toMatchObject({ ok: false, status: 409 })
  })

  it('refuses a wallet too low before anything is held, and holds nothing when it runs dry meanwhile', async () => {
    await startCustom(OWNER, site)
    w.balance = 50
    expect(await confirmCustom(site, INR)).toMatchObject({ ok: false, status: 402, code: 'wallet_low', extra: { needed: { amount: 149, currency: 'INR' }, topUpUrl: '/dashboard/wallet' } })
    expect(latest()).toMatchObject({ stage: 'wishes', attempts: 0 })

    vi.mocked(walletCanPay).mockResolvedValueOnce({ ok: true, balance: 500, floor: 0, unlimited: false, shortInr: 0 })
    expect(await confirmCustom(site, INR)).toMatchObject({ ok: true })
    await drain()
    expect(latest()).toMatchObject({ stage: 'wishes', attempts: 0, error: 'wallet_low', charged: null })
    expect(engine.openings).not.toHaveBeenCalled()
    expect(w.holds.size).toBe(0)
    expect(w.balance).toBe(50)
    expect(await confirmCustom(site, { amount: 150, currency: 'INR' })).toMatchObject({ ok: false, code: 'price_changed' })
  })

  it('settles openings whose process died by what was saved: given back without them, taken once with them', async () => {
    // Died before the job began: no hold, no try counted.
    await startCustom(OWNER, site)
    await confirmCustom(site, INR)
    q.jobs.length = 0
    later()
    await customState(site)
    await drain()
    expect(latest()).toMatchObject({ stage: 'wishes', attempts: 0 })

    // Died while the openings were made: the held price comes back.
    engine.openings.mockImplementationOnce(hang)
    await confirmCustom(site, INR)
    await drain()
    expect(w.balance).toBe(801)
    later()
    await customState(site)
    await drain()
    expect(latest()).toMatchObject({ stage: 'wishes', attempts: 1, charged: null })
    expect(w.balance).toBe(1000)

    // Died once both were saved: the price is taken, once.
    db.die.after = m => !!m.set?.custom?.openings?.length
    await confirmCustom(site, INR)
    await drain()
    db.die.after = undefined
    later()
    await customState(site)
    await drain()
    expect(latest()).toMatchObject({ stage: 'choose', charged: INR, attempts: 2 })
    expect(w.balance).toBe(801)
    expect(paidRows()).toHaveLength(1)
  })

  it('goes on from the choice when the process died after the price was taken', async () => {
    await startCustom(OWNER, site)
    db.die.before = m => m.to === 'choose'
    await confirmCustom(site, INR)
    await drain()
    expect(latest().stage).toBe('openings')
    db.die.before = undefined
    later()
    await customState(site)
    await drain()
    expect(latest()).toMatchObject({ stage: 'choose', charged: INR })
    expect(w.balance).toBe(801)
    expect(paidRows()).toHaveLength(1)
  })

  it('goes on when the process died while building, checking or changing, never charging again', async () => {
    await toChoose()
    engine.rest.mockImplementationOnce(hang)
    await chooseOpening(site, 1)
    await drain()
    expect(latest()).toMatchObject({ stage: 'building', custom: { chosen: 1 } })
    later()
    await customState(site)
    await drain()
    expect(latest().stage).toBe('ready')

    engine.changes.mockImplementationOnce(hang)
    await askChanges(site, ['Bigger photos of the room'])
    await drain()
    later()
    await customState(site)
    await drain()
    expect(latest()).toMatchObject({ stage: 'ready', custom: { changes: { done: true } } })

    db.rows.length = 0
    await toChoose()
    engine.look.mockImplementationOnce(hang)
    await chooseOpening(site, 0)
    await drain()
    expect(latest().stage).toBe('checking')
    later()
    await customState(site)
    await drain()
    expect(latest().stage).toBe('ready')
    expect(w.balance).toBe(1000 - 2 * 199)
    expect(paidRows()).toHaveLength(2)
  })

  it('pays back a design that cannot be made, once however often the refund is tried', async () => {
    await toChoose()
    engine.rest.mockRejectedValue(new Error('the page did not come out'))
    await chooseOpening(site, 0)
    await drain()
    for (let i = 0; i < 3; i++) {
      await customState(site)
      await drain()
    }
    expect(engine.rest).toHaveBeenCalledTimes(3)
    expect(latest()).toMatchObject({ stage: 'failed', status: 'discarded', error: 'cannot_make', charged: INR })
    expect(latest().refundedAt).toBeTruthy()
    expect(w.balance).toBe(1000)

    expect(await Promise.all([refundOnce(latest() as any), refundOnce(latest() as any)])).toEqual(['already', 'already'])
    // The mark lost after the credit (the process died between them): not credited again.
    latest().refundedAt = null
    await customState(site)
    expect(latest().refundedAt).toBeTruthy()
    expect(w.balance).toBe(1000)
    expect(w.usage.filter(u => u.price < 0)).toHaveLength(1)

    // Two refunds at once, neither done before: one credit.
    latest().refundedAt = null
    w.ledger.delete(`refund:${latest().chargeRef}`)
    w.balance -= 199
    expect((await Promise.all([refundOnce(latest() as any), refundOnce(latest() as any)])).sort()).toEqual(['already', 'refunded'])
    expect(w.balance).toBe(1000)
  })

  it('keeps one budget for all AI of a design, holds back the look check and the round of changes, and checks it before each call', async () => {
    engine.openings.mockImplementation(async () => {
      expect(metered()?.remainingInr).toBe(130)
      meterAiCost(40)
      return { openings: [OPENING('Warm'), OPENING('Bold')], brief: {}, plan: {}, answers: {} }
    })
    engine.rest.mockImplementation(async () => {
      // 130 - 40, less ₹25 for the look check and ₹18 for the round of changes.
      expect(metered()?.remainingInr).toBe(47)
      meterAiCost(40)
      expect(holdBudget(8)).toBeNull()
      expect(holdBudget(5)).toBeTypeOf('function')
      return MADE
    })
    engine.look.mockImplementation(async () => {
      // 130 - 80, less the ₹18 kept for the round of changes.
      expect(metered()?.remainingInr).toBe(32)
      throw new Error('no room left to look')
    })
    await toChoose()
    expect(latest().spentInr).toBe(40)
    await chooseOpening(site, 0)
    await drain()
    // The look check never fails a design: ready on what the code shows.
    expect(latest()).toMatchObject({ stage: 'ready', spentInr: 80 })

    db.rows.length = 0
    await startCustom(OWNER, site)
    latest().spentInr = 125
    expect(await confirmCustom(site, INR)).toMatchObject({ ok: false, status: 409, code: 'cannot_make' })
    expect(latest().stage).toBe('failed')
  })

  it('includes one round of up to three changes, never charged', async () => {
    await toReady()
    const wishes = ['Bigger photos please', 'A softer green', 'Prices nearer the top', 'And a fourth']
    const both = await Promise.all([askChanges(site, wishes), askChanges(site, wishes)])
    expect(both.filter(r => r.ok)).toHaveLength(1)
    expect(latest().custom.changes.wishes).toEqual(wishes.slice(0, 3))
    await drain()
    expect(latest()).toMatchObject({ stage: 'ready', custom: { changes: { done: true } } })
    expect(await askChanges(site, ['Once more'])).toMatchObject({ ok: false, code: 'changes_used' })
    expect(w.balance).toBe(801)
    expect(w.holds.size).toBe(1)
  })

  it('keeps what the round changed: the page, the colours, the words and the look the editor goes on from', async () => {
    await toReady()
    engine.changes.mockImplementationOnce(async () => ({ page: { blocks: ['changed'] }, theme: { primary: '#0f766e' }, content: { words: { headline: 'Warm bread' } }, studio: { direction: { id: 'teal' } } }))
    await askChanges(site, ['A softer green', 'Say warm bread'])
    await drain()
    expect(latest()).toMatchObject({ stage: 'ready', error: null, page: { blocks: ['changed'] }, theme: { primary: '#0f766e' }, content: { words: { headline: 'Warm bread' } }, studio: { direction: { id: 'teal' } }, custom: { changes: { done: true } } })
    expect(keep).not.toHaveBeenCalled()
  })

  it('says so when no change of the page meets the wishes, and keeps the round for other words, without trying again', async () => {
    await toReady()
    engine.changes.mockImplementationOnce(async () => {
      throw Object.assign(new Error('the wishes ask for no change this page can make'), { name: 'NoChangeError' })
    })
    await askChanges(site, ['An online shop'])
    await drain()
    expect(latest()).toMatchObject({ stage: 'ready', error: 'changes_unclear', custom: { changes: { done: false } } })
    expect(engine.changes).toHaveBeenCalledTimes(1)
    expect(await askChanges(site, ['Bigger photos please'])).toMatchObject({ ok: true })
    await drain()
    expect(latest()).toMatchObject({ stage: 'ready', error: null, custom: { changes: { done: true, wishes: ['Bigger photos please'] } } })
    expect(w.balance).toBe(801)
  })

  it('gives up the round at once when the design’s money is spent, and keeps it to ask again', async () => {
    await toReady()
    engine.changes.mockImplementationOnce(async () => {
      throw Object.assign(new Error('The free generation budget is spent'), { name: 'StudioBudgetError' })
    })
    await askChanges(site, ['Bigger photos please'])
    await drain()
    expect(latest()).toMatchObject({ stage: 'ready', error: 'changes_failed', custom: { changes: { done: false } } })
    expect(engine.changes).toHaveBeenCalledTimes(1)
  })

  it('puts the new design on the site, goes back to the old one and uses the new one again', async () => {
    await toReady()
    apply.mockResolvedValueOnce({ ok: false, status: 422, code: 'apply_failed' })
    expect(await useNewDesign(OWNER, site)).toMatchObject({ ok: false, status: 422 })
    expect(latest().stage).toBe('ready')
    expect(await useNewDesign(OWNER, site)).toMatchObject({ ok: true })
    expect(latest()).toMatchObject({ stage: 'taken', status: 'published', custom: { live: 'new' } })
    expect(await goBackToOld(OWNER, site)).toMatchObject({ ok: true })
    expect(latest().custom.live).toBe('old')
    expect(await useNewDesign(OWNER, site)).toMatchObject({ ok: true })
    expect(latest().custom.live).toBe('new')
    expect(apply.mock.calls.map(c => c[3])).toEqual(['new', 'new', 'old', 'new'])

    // Changes after it was taken: from the page as the owner left it, and the site follows the changed page.
    await askChanges(site, ['Bigger photos please'])
    expect(latest()).toMatchObject({ stage: 'changing', status: 'published' })
    await drain()
    expect(latest()).toMatchObject({ stage: 'taken', status: 'published' })
    expect(keep).toHaveBeenCalledWith(expect.objectContaining({ stage: 'changing' }), site)
    expect(apply.mock.calls.at(-1)?.[3]).toBe('new')
    expect(w.balance).toBe(801)
  })
})

describe('custom design: the price in the wallet’s currency', () => {
  async function pay(price: { amount: number; currency: string }) {
    prices.now = price
    w.currency = price.currency
    await startCustom(OWNER, site)
    expect(await confirmCustom(site, price)).toMatchObject({ ok: true })
    await drain()
  }
  async function cannotBeMade() {
    engine.rest.mockRejectedValue(new Error('the page did not come out'))
    await chooseOpening(site, 0)
    await drain()
    for (let i = 0; i < 3; i++) {
      await customState(site)
      await drain()
    }
  }

  it('charges a dollar wallet in dollars, keeps the amount with its currency and pays back exactly that', async () => {
    w.balance = 10
    await pay({ amount: 2.49, currency: 'USD' })
    expect(latest()).toMatchObject({ stage: 'choose', charged: { amount: 2.49, currency: 'USD' }, custom: { price: { amount: 2.49, currency: 'USD' } } })
    expect(w.balance).toBeCloseTo(7.51)
    await cannotBeMade()
    expect(latest()).toMatchObject({ stage: 'failed', refundedAt: expect.any(String) })
    expect(w.ledger.get(`refund:${latest().chargeRef}`)).toBe(2.49)
    expect(w.balance).toBeCloseTo(10)
  })

  it('charges a yen wallet whole yen and pays back the same, never a fraction', async () => {
    w.balance = 5000
    await pay({ amount: 380, currency: 'JPY' })
    expect(latest().charged).toEqual({ amount: 380, currency: 'JPY' })
    expect(w.balance).toBe(4620)
    await cannotBeMade()
    expect(w.ledger.get(`refund:${latest().chargeRef}`)).toBe(380)
    expect(w.balance).toBe(5000)
  })

  it('refuses a wallet in another currency, or no price in it, holding nothing: never converted', async () => {
    w.currency = 'USD'
    await startCustom(OWNER, site)
    expect(await confirmCustom(site, INR)).toMatchObject({ ok: false, status: 409, code: 'no_price' })
    expect(await confirmCustom(site, { amount: 199, currency: 'USD' })).toMatchObject({ ok: false, code: 'price_changed', extra: { price: INR } })
    prices.now = null
    expect(await confirmCustom(site, INR)).toMatchObject({ ok: false, status: 409, code: 'no_price' })
    expect(w.holds.size).toBe(0)
    expect(latest()).toMatchObject({ stage: 'wishes', charged: null })
  })

  it('shows no price a wallet in another currency would pay, and once paid always the price that was paid', async () => {
    await startCustom(OWNER, site)
    expect(await priceFor(site, latest() as any)).toEqual(INR)
    w.currency = 'USD'
    expect(await priceFor(site, latest() as any)).toBeNull()
    w.currency = 'INR'
    expect(await confirmCustom(site, INR)).toMatchObject({ ok: true })
    await drain()
    w.currency = 'USD'
    prices.now = { amount: 249, currency: 'INR' }
    expect(await priceFor(site, latest() as any)).toEqual(INR)
  })

  it('pays nothing back into a wallet that now holds another currency than the one paid: a person decides', async () => {
    await toChoose()
    w.currency = 'USD'
    expect(await refundOnce(latest() as any)).toBe('failed')
    expect(w.ledger.has(`refund:${latest().chargeRef}`)).toBe(false)
    expect(latest().refundedAt).toBeNull()
  })

  it('starts from the wishes no design met yet, said on calls or in the portal', () => {
    const wishes = [
      { from: 'call', text: 'Warm, and quick to book a table', at: '2026-12-28T09:00:00Z' },
      { from: 'portal', text: 'More of the terrace', at: '2026-12-29T08:00:00Z' },
      { from: 'elsewhere', text: 'Not this one', at: '2026-12-29T09:00:00Z' },
    ]
    expect(wishesFromCall({ wishes }).text).toBe('More of the terrace Warm, and quick to book a table')
  })
})
