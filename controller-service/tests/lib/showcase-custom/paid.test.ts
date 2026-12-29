import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { Wallet } from './flow-fakes'

// Money already paid on a custom design, over the stand-ins of flow.test.ts: a try whose price was taken never goes
// back to the wishes, a taken try found at a new confirm goes on or is paid back first, and the controller's sweep goes
// on with paid stages and pays back failed designs without the owner looking, also with the switch off. And the price
// in a store's own currency: taken from the rupee ledger at its wallet's rate, recorded and paid back as it was seen.

const w = vi.hoisted((): Wallet => ({ balance: 1000, currency: 'INR', ledger: new Map(), holds: new Map(), usage: [] }))
const prices = vi.hoisted(() => ({ now: { amount: 199, currency: 'INR' } as { amount: number; currency: string } | null }))
const q = vi.hoisted(() => ({ jobs: [] as (() => Promise<unknown>)[], errors: [] as unknown[] }))
const engine = vi.hoisted(() => ({ openings: vi.fn(), rest: vi.fn(), look: vi.fn(), changes: vi.fn() }))
const apply = vi.hoisted(() => vi.fn())
const keep = vi.hoisted(() => vi.fn())
const country = vi.hoisted(() => ({ storeTerms: vi.fn() }))
const hold = vi.hoisted(() => vi.fn())
const site = vi.hoisted(() => ({ id: '5a5a5a5a-0000-4000-8000-000000000001', content: { wishes: [{ from: 'call', text: 'Warm, and quick to book a table', at: '2026-12-28T09:00:00Z' }] } }) as any)

const db = await vi.hoisted(async () => (await import('./flow-fakes')).fakeRevisions())
const sql = await vi.hoisted(async () => (await import('./flow-fakes')).fakeSql(w))
const wallet = await vi.hoisted(async () => (await import('./flow-fakes')).fakeWallet(w))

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
vi.mock('@controller/lib/region/item-price', () => ({ itemPriceFor: vi.fn(async () => prices.now) }))
vi.mock('@controller/lib/region/country-prices', () => country)
vi.mock('@/lib/payments/wallet', () => wallet)
vi.mock('@/lib/billing/price-version', () => ({ holdPriceVersion: hold }))

import { chooseOpening, confirmCustom, customState, startCustom } from '@controller/lib/showcase-custom/flow'
import { sweepCustoms } from '@controller/lib/showcase-custom/worker'
import { itemPriceFor } from '@controller/lib/region/item-price'
import { meterAiCost } from '@/lib/ai/cost-meter'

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

beforeEach(() => {
  vi.clearAllMocks()
  db.rows.length = 0
  db.clock.now = Date.parse('2026-12-29T10:00:00Z')
  db.die.before = db.die.after = db.die.fail = undefined
  Object.assign(w, { balance: 1000, currency: 'INR', shown: undefined })
  prices.now = { ...INR }
  w.ledger.clear()
  w.holds.clear()
  w.usage.length = 0
  q.jobs.length = q.errors.length = 0
  process.env.SHOWCASE_CUSTOM_DESIGN = 'on'
  delete process.env.SHOWCASE_CUSTOM_BUDGET_INR
  for (const f of [...Object.values(engine), ...Object.values(country), apply, keep]) f.mockReset()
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

describe('custom design: money already paid', () => {
  it('never sends a try back to the wishes once its price is taken: the next look moves it on, one debit', async () => {
    await startCustom(OWNER, site)
    db.die.fail = m => m.to === 'choose'
    await confirmCustom(site, INR)
    await drain()
    expect(latest()).toMatchObject({ stage: 'openings', workerId: null, attempts: 1 })
    expect(latest().custom.openings).toHaveLength(2)
    expect(w.balance).toBe(801)
    db.die.fail = undefined
    expect(await confirmCustom(site, INR)).toMatchObject({ ok: false, status: 409, code: 'busy' })
    await customState(site)
    await drain()
    expect(latest()).toMatchObject({ stage: 'choose', charged: INR })
    expect(w.balance).toBe(801)
    expect(paidRows()).toHaveLength(1)
  })

  it('goes on with a taken try found at a new confirm, or pays it back before holding again', async () => {
    // Try 1 paid, the design back at its wishes without the charge (as before this repair).
    const forgotten = (openings: boolean) =>
      Object.assign(latest(), { stage: 'wishes', status: 'building', charged: null, workerId: null, custom: { ...latest().custom, openings: openings ? latest().custom.openings : [] } })
    await toChoose()
    forgotten(true)
    expect(await confirmCustom(site, INR)).toMatchObject({ ok: true, design: { stage: 'choose', charged: INR } })
    expect(w.holds.size).toBe(1)
    expect(w.balance).toBe(801)

    forgotten(false)
    expect(await confirmCustom(site, INR)).toMatchObject({ ok: true, design: { stage: 'openings' } })
    await drain()
    const id = latest().id
    expect(latest()).toMatchObject({ stage: 'choose', charged: INR, chargeRef: `showcase-custom:${id}:2` })
    expect(w.ledger.get(`refund:showcase-custom:${id}:1`)).toBe(199)
    expect(w.balance).toBe(801)

    // At the last try: paid back, then failed with nothing charged.
    forgotten(false)
    latest().attempts = 3
    expect(await confirmCustom(site, INR)).toMatchObject({ ok: false, status: 409, code: 'cannot_make' })
    expect(w.balance).toBe(1000)
  })

  it('fails a design whose price was taken without both openings, and the sweep pays it back once the wallet can take it', async () => {
    await startCustom(OWNER, site)
    db.die.fail = m => m.to === 'choose'
    await confirmCustom(site, INR)
    await drain()
    db.die.fail = undefined
    latest().custom.openings = []
    w.currency = 'EUR'
    await customState(site)
    await drain()
    expect(latest()).toMatchObject({ stage: 'failed', error: 'cannot_make', charged: INR, refundedAt: null })
    expect(await sweepCustoms()).toEqual({ resumed: 0, refunded: 0, waiting: 1 })
    expect(w.balance).toBe(801)

    w.currency = 'INR'
    expect(await sweepCustoms()).toEqual({ resumed: 0, refunded: 1, waiting: 0 })
    expect(latest().refundedAt).toBeTruthy()
    expect(w.balance).toBe(1000)
    expect(await sweepCustoms()).toEqual({ resumed: 0, refunded: 0, waiting: 0 })
  })

  it('goes on with a paid stage whose worker died, nobody looking and the switch off; nothing waiting, nothing done', async () => {
    expect(await sweepCustoms()).toEqual({ resumed: 0, refunded: 0, waiting: 0 })
    await toChoose()
    engine.rest.mockImplementationOnce(hang)
    await chooseOpening(site, 0)
    await drain()
    process.env.SHOWCASE_CUSTOM_DESIGN = 'off'
    expect(await sweepCustoms()).toEqual({ resumed: 0, refunded: 0, waiting: 0 })
    later()
    expect(await sweepCustoms()).toEqual({ resumed: 1, refunded: 0, waiting: 0 })
    await drain()
    expect(latest()).toMatchObject({ stage: 'ready', charged: INR })
    expect(engine.rest).toHaveBeenCalledTimes(2)
    expect(w.balance).toBe(801)
  })
})

describe('custom design: paid in the store’s own currency', () => {
  const USD = { amount: 2.49, currency: 'USD' }
  // A made-up version of a country's prices: what one rupee is worth in its currency.
  const sells = (price: typeof USD, perInr: number) => {
    prices.now = price
    country.storeTerms.mockResolvedValue({ currency: price.currency, perInr, inrRate: 1 / perInr, set: { id: 'set-1', country: 'US', rateAsOf: '2026-12-01' } })
    hold.mockReset().mockImplementation(async (_tenant: string, setId: string) => {
      w.shown = { currency: price.currency, perInr }
      return setId
    })
  }
  async function pay(price: typeof USD) {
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

  it('takes a dollar price at the wallet’s rate, records it in dollars and pays back exactly that', async () => {
    sells(USD, 0.0132)
    await pay(USD)
    expect(itemPriceFor).toHaveBeenCalledWith('showcase_redesign', { tenantId: '11111111-1111-4111-8111-111111111111' })
    expect(latest()).toMatchObject({ stage: 'choose', charged: USD, custom: { price: USD } })
    // The store's first payment in dollars fixes its prices and its wallet's rate: $13.20 less $2.49 is $10.71.
    expect(hold).toHaveBeenCalledWith('11111111-1111-4111-8111-111111111111', 'set-1')
    expect(w.shown).toEqual({ currency: 'USD', perInr: 0.0132 })
    expect(w.balance).toBeCloseTo(811.36)
    expect(paidRows()).toEqual([{ price: 188.64, walletRef: `aigen:showcase-custom:${latest().id}:1` }])

    await cannotBeMade()
    expect(latest()).toMatchObject({ stage: 'failed', charged: USD, refundedAt: expect.any(String) })
    expect(wallet.creditWallet).toHaveBeenCalledWith(expect.objectContaining({ own: { currency: 'USD', minor: 249 } }))
    expect(w.balance).toBeCloseTo(1000)
    expect(w.usage.at(-1)).toEqual({ price: -188.64, walletRef: `refund:${latest().chargeRef}` })
  })

  it('takes whole yen and pays back the same, never a fraction', async () => {
    w.balance = 5000
    sells({ amount: 380, currency: 'JPY' }, 1.9)
    await pay({ amount: 380, currency: 'JPY' })
    expect(latest().charged).toEqual({ amount: 380, currency: 'JPY' })
    expect(w.balance).toBe(4800)
    await cannotBeMade()
    expect(wallet.creditWallet).toHaveBeenCalledWith(expect.objectContaining({ own: { currency: 'JPY', minor: 380 } }))
    expect(w.balance).toBe(5000)
  })

  it('says what a wallet too low has and needs in the currency it is shown in, and fixes nothing yet', async () => {
    w.balance = 100
    sells(USD, 0.0132)
    await startCustom(OWNER, site)
    expect(await confirmCustom(site, USD)).toMatchObject({ ok: false, status: 402, code: 'wallet_low', extra: { balance: { amount: 1.32, currency: 'USD' }, needed: { amount: 1.17, currency: 'USD' }, price: USD } })
    // The Indian price is not the price there.
    expect(await confirmCustom(site, INR)).toMatchObject({ ok: false, status: 409, code: 'price_changed', extra: { price: USD } })
    expect(w.shown).toBeUndefined()
    expect(latest()).toMatchObject({ stage: 'wishes', attempts: 0 })
  })

  it('takes nothing when the wallet can’t be kept in the price’s currency, and counts no try', async () => {
    sells(USD, 0.0132)
    hold.mockRejectedValueOnce(new Error('these prices are gone'))
    await pay(USD)
    expect(latest()).toMatchObject({ stage: 'wishes', attempts: 0, error: 'openings_failed', charged: null })
    expect(engine.openings).not.toHaveBeenCalled()
    expect(w.holds.size).toBe(0)
    expect(w.balance).toBe(1000)
  })

  it('takes rupees from a store abroad while billing there is off, its wallet left in rupees', async () => {
    country.storeTerms.mockResolvedValue({ currency: 'INR', perInr: null, inrRate: 1, set: null })
    await toChoose()
    expect(latest()).toMatchObject({ charged: INR, custom: { price: INR } })
    expect(w.balance).toBe(801)
    expect(w.shown).toBeUndefined()
    expect(hold).not.toHaveBeenCalled()
  })
})
