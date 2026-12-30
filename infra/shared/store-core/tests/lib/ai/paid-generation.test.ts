import { describe, it, expect, vi, beforeEach } from 'vitest'

// The control plane's ai_wallet_holds, in memory; walletTx rolls it back when its callback throws.
type Hold = Record<string, any>
const holds = new Map<string, Hold>()
const holdDb = { query: vi.fn(async (sql: string, p: any[] = []) => holdSql(sql, p)) }
const cpQuery = vi.fn()
const margin = vi.hoisted(() => ({ ai: 3 }))

vi.mock('@jeffi/wallet', () => ({
  trueUp: vi.fn(),
  debitIn: vi.fn(),
  trueUpIn: vi.fn(),
  controlPlanePool: () => holdDb,
  walletTx: async (fn: (c: unknown) => Promise<unknown>) => {
    const snapshot = new Map([...holds].map(([k, v]) => [k, { ...v }]))
    try {
      return await fn(holdDb)
    } catch (e) {
      holds.clear()
      snapshot.forEach((v, k) => holds.set(k, v))
      throw e
    }
  },
}))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: cpQuery }), lookupTenantContextById: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ resolveTenant: vi.fn(), runWithTenantContext: vi.fn((_ctx: unknown, fn: () => unknown) => fn()) }))
vi.mock('@/lib/billing/margins', () => ({ loadMargins: async () => ({ ai: (margin.ai - 1) * 100, shipping: 40 }), marginFactor: (kind: string) => (kind === 'ai' ? margin.ai : 1.4) }))
vi.mock('@/lib/ai/billing', () => ({ runPlatformFunded: (_label: string, _budget: number, fn: () => Promise<unknown>) => fn() }))

import { generationCharge, aiRegenMargin, SITE_REGEN_MARGIN, siteRegenCapInr, runPaidGeneration, PaidGenerationError, estimateGeneration, sweepStaleHolds } from '@/lib/ai/paid-generation'
import { meterAiCost, metered } from '@/lib/ai/cost-meter'
import { debitIn, trueUp, trueUpIn } from '@jeffi/wallet'
import { query } from '@/lib/shared/db'
import { lookupTenantContextById } from '@/lib/tenant-registry'
import { resolveTenant, runWithTenantContext } from '@/lib/tenancy/tenant-context'

const TENANT = '11111111-1111-1111-1111-111111111111'
const REF = 'aigen:site:abc'
const KEY = `${TENANT}|${REF}`
const gen = { tenantId: TENANT, capInr: 900, ref: 'site:abc', label: 'Site generation (Site Builder)' }
const STORE = { tenantId: TENANT, slug: 's', displayName: null, plan: null, infra: { rdsEndpoint: 'db' } }

function holdSql(sql: string, p: any[]) {
  const h = holds.get(`${p[0]}|${p[1]}`)
  const res = (rows: unknown[] = []) => ({ rows, rowCount: rows.length })
  if (sql.startsWith('INSERT INTO ai_wallet_holds')) {
    holds.set(`${p[0]}|${p[1]}`, { tenant_id: p[0], external_ref: p[1], cap_inr: String(p[2]), margin: String(p[3]), feature: p[4], usage_db: p[5], cost_inr: '0', started: Date.now(), settled_by: null, charged_inr: null, last_error: null })
    return res([{}])
  }
  if (sql.includes('GREATEST(cost_inr')) {
    if (h && !h.settled_by) h.cost_inr = String(Math.max(Number(h.cost_inr), p[2]))
    return res()
  }
  if (sql.includes('FOR UPDATE')) return res(h ? [{ ...h }] : [])
  if (sql.includes('SET settled_at')) return res([Object.assign(h!, { settled_by: p[2], charged_inr: String(p[3]), cost_inr: String(p[4]) })])
  if (sql.includes('SET last_error')) {
    if (h && !h.settled_by) h.last_error = p[2]
    return res()
  }
  if (sql.includes('WHERE settled_at IS NULL AND started_at')) {
    return res([...holds.values()].filter(x => !x.settled_by && x.started <= Date.now() - p[0] * 1000).map(x => ({ ...x, started_at: new Date(x.started) })))
  }
  throw new Error(`unexpected SQL: ${sql}`)
}

/** An open hold taken three hours ago, as a run that died leaves it. */
const seedHold = (over: Hold = {}) =>
  holds.set(KEY, { tenant_id: TENANT, external_ref: REF, cap_inr: '900', margin: '3', cost_inr: '10', feature: 'site_generation', usage_db: 'store', started: Date.now() - 3 * 3600_000, settled_by: null, charged_inr: null, last_error: null, ...over })

const usageRows = () => [...vi.mocked(query).mock.calls, ...cpQuery.mock.calls].filter(c => /INSERT INTO ai_usage/.test(String(c[0])))

beforeEach(() => {
  vi.clearAllMocks()
  holds.clear()
  margin.ai = 3
  delete process.env.SITE_REGEN_CAP_INR
  vi.mocked(debitIn).mockResolvedValue({ ok: true, charged: true, balance: 100 } as any)
  vi.mocked(trueUpIn).mockResolvedValue(undefined)
  vi.mocked(trueUp).mockResolvedValue(undefined)
  vi.mocked(query).mockResolvedValue({ rows: [], rowCount: 1 } as any)
  vi.mocked(resolveTenant).mockResolvedValue(STORE as any)
  vi.mocked(lookupTenantContextById).mockResolvedValue(STORE as any)
})

describe('generationCharge', () => {
  it('is provider cost × margin to the paisa, never above the cap', () => {
    expect(generationCharge(12.345, 900, 1.5)).toBe(18.52)
    expect(generationCharge(700, 900, 1.5)).toBe(900)
    expect(generationCharge(0, 900, 1.5)).toBe(0)
    expect(generationCharge(-3, 900, 1.5)).toBe(0)
  })

  it('follows the AI margin module (3× by default), not an env var', () => {
    expect(aiRegenMargin()).toBe(3)
    expect(generationCharge(10, 900)).toBe(30)
    margin.ai = 2
    expect(aiRegenMargin()).toBe(2)
    expect(generationCharge(10, 900)).toBe(20)
  })

  it('caps a site regeneration at ₹1,000 + 50%, whatever the AI margin, unless SITE_REGEN_CAP_INR overrides', () => {
    expect(SITE_REGEN_MARGIN).toBe(1.5)
    expect(siteRegenCapInr()).toBe(1500)
    margin.ai = 2
    expect(siteRegenCapInr()).toBe(1500)
    process.env.SITE_REGEN_CAP_INR = '750'
    expect(siteRegenCapInr()).toBe(750)
  })
})

describe('runPaidGeneration', () => {
  it('holds and records the cap, runs on a budget of cap / margin, and trues the hold up to cost × margin', async () => {
    const r = await runPaidGeneration(gen, async () => {
      expect(metered()?.remainingInr).toBe(300)
      meterAiCost(20)
      meterAiCost(5.2)
      return 'site'
    })
    expect(debitIn).toHaveBeenCalledWith(holdDb, { tenantId: TENANT, amountInr: 900, category: 'ai', externalRef: REF, note: 'AI: Site generation (Site Builder)' })
    expect(trueUpIn).toHaveBeenCalledWith(holdDb, { tenantId: TENANT, amountInr: 75.6, externalRef: REF })
    expect(r).toEqual({ chargedInr: 75.6, costInr: 25.2, result: 'site' })
    expect(holds.get(KEY)).toMatchObject({ cap_inr: '900', margin: '3', feature: 'site_generation', usage_db: 'store', cost_inr: '25.2', settled_by: 'run', charged_inr: '75.6' })
    expect(usageRows().map(c => c[1])).toEqual([['site_generation', 75.6, REF, 'site:abc']])
  })

  it('charges and records a margin of its own over the AI margin', async () => {
    const r = await runPaidGeneration({ ...gen, margin: SITE_REGEN_MARGIN }, async () => {
      expect(metered()?.remainingInr).toBe(600)
      meterAiCost(400)
      return 'site'
    })
    expect(r).toMatchObject({ chargedInr: 600, costInr: 400 })
    expect(holds.get(KEY)).toMatchObject({ margin: '1.5', charged_inr: '600' })
  })

  it('checkpoints the running cost on its hold, one write at a time', async () => {
    await runPaidGeneration(gen, async () => {
      meterAiCost(1)
      meterAiCost(2)
      meterAiCost(3)
      await new Promise(r => setTimeout(r, 0))
      expect(holds.get(KEY)!.cost_inr).toBe('6')
    })
    const writes = holdDb.query.mock.calls.filter(c => /GREATEST\(cost_inr/.test(c[0]))
    expect(writes.map(c => c[1]![2])).toEqual([1, 6])
  })

  it('refuses with a 402 wallet_low before running when the wallet cannot hold the cap', async () => {
    vi.mocked(debitIn).mockResolvedValue({ ok: false, error: 'insufficient_balance', balance: 120, needed: 780 } as any)
    const fn = vi.fn()
    const err = await runPaidGeneration(gen, fn).catch(e => e)
    expect(err).toBeInstanceOf(PaidGenerationError)
    expect(err.status).toBe(402)
    expect(err.body()).toMatchObject({ code: 'wallet_low', balanceInr: 120, neededInr: 780, capInr: 900 })
    expect(fn).not.toHaveBeenCalled()
    expect(trueUpIn).not.toHaveBeenCalled()
    expect(holds.size).toBe(0)
  })

  it('refuses a ref that already ran', async () => {
    vi.mocked(debitIn).mockResolvedValue({ ok: true, charged: false, balance: 1000 } as any)
    const fn = vi.fn()
    const err = await runPaidGeneration(gen, fn).catch(e => e)
    expect(err.code).toBe('duplicate')
    expect(fn).not.toHaveBeenCalled()
    expect(holds.size).toBe(0)
  })

  it('refunds the whole hold when fn throws before spending, and rethrows', async () => {
    const boom = new Error('draft failed')
    await expect(runPaidGeneration(gen, async () => Promise.reject(boom))).rejects.toBe(boom)
    expect(trueUpIn).toHaveBeenCalledWith(holdDb, expect.objectContaining({ amountInr: 0, externalRef: REF }))
    expect(usageRows()).toEqual([])
  })

  it('charges what was spent when fn throws after spending', async () => {
    const boom = new Error('half way')
    await expect(
      runPaidGeneration(gen, async () => {
        meterAiCost(10)
        throw boom
      })
    ).rejects.toBe(boom)
    expect(trueUpIn).toHaveBeenCalledWith(holdDb, expect.objectContaining({ amountInr: 30 }))
  })

  it('holds and charges the flagship like any tenant', async () => {
    const FLAGSHIP = '00000000-0000-0000-0000-000000000000'
    const r = await runPaidGeneration({ ...gen, tenantId: FLAGSHIP }, async () => {
      meterAiCost(40)
      return 1
    })
    expect(debitIn).toHaveBeenCalledWith(holdDb, expect.objectContaining({ tenantId: FLAGSHIP }))
    expect(holds.get(`${FLAGSHIP}|${REF}`)).toBeTruthy()
    expect(r).toMatchObject({ chargedInr: 120, costInr: 40, result: 1 })
  })

  it('writes a services tenant’s charge row to the platform database, not its own', async () => {
    vi.mocked(resolveTenant).mockResolvedValue({ ...STORE, infra: null } as any)
    await runPaidGeneration({ ...gen, capInr: 100, feature: 'showcase_generation' }, async () => {
      meterAiCost(10)
    })
    expect(holds.get(KEY)).toMatchObject({ usage_db: 'platform', feature: 'showcase_generation' })
    expect(query).not.toHaveBeenCalled()
    expect(cpQuery).toHaveBeenCalledWith(expect.stringMatching(/INSERT INTO ai_usage/), ['showcase_generation', 30, REF, 'site:abc'])
  })

  it('reports the whole hold as charged and leaves it to the sweep when the true-up keeps failing', async () => {
    vi.useFakeTimers()
    vi.mocked(trueUpIn).mockRejectedValue(new Error('db down'))
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const p = runPaidGeneration(gen, async () => {
      meterAiCost(10)
    })
    await vi.runAllTimersAsync()
    expect((await p).chargedInr).toBe(900)
    expect(trueUpIn).toHaveBeenCalledTimes(3)
    expect(holds.get(KEY)).toMatchObject({ settled_by: null, cost_inr: '10' })
    expect(usageRows()).toEqual([])
    err.mockRestore()
    vi.useRealTimers()
  })

  it('trues the debit up directly when its hold record is gone', async () => {
    const r = await runPaidGeneration(gen, async () => {
      meterAiCost(10)
      holds.clear()
    })
    expect(r.chargedInr).toBe(30)
    expect(trueUp).toHaveBeenCalledWith({ tenantId: TENANT, amountInr: 30, externalRef: REF, note: 'AI: Site generation (Site Builder)' })
  })
})

describe('runPaidGeneration, flat (a Showcase redesign)', () => {
  const flat = { ...gen, capInr: 50, feature: 'showcase_generation', flat: { budgetInr: 100 } }
  const checkpoints = () => holdDb.query.mock.calls.filter(c => /GREATEST\(cost_inr/.test(c[0]))

  it('holds the price, runs on its own budget and charges exactly the price, whatever the AI used', async () => {
    for (const spent of [5, 90]) {
      vi.clearAllMocks()
      holds.clear()
      const r = await runPaidGeneration(flat, async () => {
        expect(metered()?.remainingInr).toBe(100)
        meterAiCost(spent)
        return 'page'
      })
      expect(debitIn).toHaveBeenCalledWith(holdDb, expect.objectContaining({ amountInr: 50, externalRef: REF }))
      expect(trueUpIn).toHaveBeenCalledWith(holdDb, { tenantId: TENANT, amountInr: 50, externalRef: REF })
      expect(r).toEqual({ chargedInr: 50, costInr: spent, result: 'page' })
      expect(holds.get(KEY)).toMatchObject({ cap_inr: '50', settled_by: 'run', charged_inr: '50', cost_inr: String(spent) })
      expect(usageRows().map(c => c[1])).toEqual([['showcase_generation', 50, REF, 'site:abc']])
      expect(checkpoints()).toEqual([])
    }
  })

  it('gives the whole price back when the run fails, even after the AI spent', async () => {
    const boom = new Error('no section could be written')
    await expect(
      runPaidGeneration(flat, async () => {
        meterAiCost(30)
        throw boom
      })
    ).rejects.toBe(boom)
    expect(trueUpIn).toHaveBeenCalledWith(holdDb, { tenantId: TENANT, amountInr: 0, externalRef: REF })
    expect(holds.get(KEY)).toMatchObject({ settled_by: 'run', charged_inr: '0' })
    expect(usageRows()).toEqual([])
  })

  it('keeps no cost on the hold, so the sweep refunds a run that died in full', async () => {
    const r = await runPaidGeneration(flat, async () => {
      meterAiCost(30)
      await new Promise(res => setTimeout(res, 0))
      expect(holds.get(KEY)!.cost_inr).toBe('0')
      expect((await sweepStaleHolds(0)).settled).toEqual([{ tenantId: TENANT, walletRef: REF, costInr: 0, chargedInr: 0, refundedInr: 50 }])
      return 'late'
    })
    expect(r.chargedInr).toBe(0)
    expect(usageRows()).toEqual([])
  })

  it('leaves a hold it could not settle at no cost, for the sweep to refund', async () => {
    vi.useFakeTimers()
    vi.mocked(trueUpIn).mockRejectedValue(new Error('db down'))
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const p = runPaidGeneration(flat, async () => {
      meterAiCost(30)
    })
    await vi.runAllTimersAsync()
    expect((await p).chargedInr).toBe(50)
    expect(holds.get(KEY)).toMatchObject({ settled_by: null, cost_inr: '0' })
    err.mockRestore()
    vi.useRealTimers()
  })

  it('names the price when the wallet is short, and runs nothing', async () => {
    vi.mocked(debitIn).mockResolvedValue({ ok: false, error: 'insufficient_balance', balance: 40, needed: 10 } as any)
    const fn = vi.fn()
    const err = await runPaidGeneration(flat, fn).catch(e => e)
    expect(err.body()).toMatchObject({ code: 'wallet_low', error: 'Your AI wallet needs ₹10.00 more: this costs ₹50.', balanceInr: 40, neededInr: 10, capInr: 50 })
    expect(fn).not.toHaveBeenCalled()
  })

  it('needs a budget', async () => {
    await expect(runPaidGeneration({ ...flat, flat: { budgetInr: 0 } }, vi.fn())).rejects.toThrow(/budgetInr/)
    expect(debitIn).not.toHaveBeenCalled()
  })
})

describe('sweepStaleHolds', () => {
  it('settles a hold open two hours on: recorded cost × margin (3×), the rest refunded, one charge row', async () => {
    seedHold()
    const s = await sweepStaleHolds()
    expect(s).toEqual({ settled: [{ tenantId: TENANT, walletRef: REF, costInr: 10, chargedInr: 30, refundedInr: 870 }], failed: [] })
    expect(trueUpIn).toHaveBeenCalledWith(holdDb, { tenantId: TENANT, amountInr: 30, externalRef: REF })
    expect(holds.get(KEY)).toMatchObject({ settled_by: 'sweep', charged_inr: '30' })
    expect(runWithTenantContext).toHaveBeenCalledWith(STORE, expect.any(Function))
    expect(usageRows().map(c => c[1])).toEqual([['site_generation', 30, REF, 'site:abc']])
    // Settled once: the next run has nothing to do.
    expect(await sweepStaleHolds()).toEqual({ settled: [], failed: [] })
    expect(trueUpIn).toHaveBeenCalledTimes(1)
  })

  it('never charges above the cap, and writes a platform-logged run’s row to the platform database', async () => {
    seedHold({ cap_inr: '100', cost_inr: '80', usage_db: 'platform', feature: 'showcase_generation' })
    const s = await sweepStaleHolds()
    expect(s.settled[0]).toMatchObject({ chargedInr: 100, refundedInr: 0 })
    expect(query).not.toHaveBeenCalled()
    expect(cpQuery).toHaveBeenCalledWith(expect.stringMatching(/INSERT INTO ai_usage/), ['showcase_generation', 100, REF, 'site:abc'])
  })

  it('refunds the whole hold when nothing was spent, with no charge row', async () => {
    seedHold({ cost_inr: '0' })
    expect((await sweepStaleHolds()).settled[0]).toMatchObject({ chargedInr: 0, refundedInr: 900 })
    expect(trueUpIn).toHaveBeenCalledWith(holdDb, expect.objectContaining({ amountInr: 0 }))
    expect(usageRows()).toEqual([])
  })

  it('leaves younger holds alone', async () => {
    seedHold({ started: Date.now() - 3600_000 })
    expect(await sweepStaleHolds()).toEqual({ settled: [], failed: [] })
    expect(trueUpIn).not.toHaveBeenCalled()
  })

  it('keeps a hold it cannot settle open, notes why, and reports it as new only once', async () => {
    seedHold()
    vi.mocked(trueUpIn).mockRejectedValue(new Error('db down'))
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const first = await sweepStaleHolds()
    expect(first.failed).toEqual([{ tenantId: TENANT, walletRef: REF, capInr: 900, error: 'db down', firstFailure: true }])
    expect(holds.get(KEY)).toMatchObject({ settled_by: null, charged_inr: null, last_error: 'db down' })
    expect((await sweepStaleHolds()).failed[0].firstFailure).toBe(false)
    err.mockRestore()
  })

  it('settles a hold once when the sweep gets there first: the run keeps its charge and writes no row of its own', async () => {
    const r = await runPaidGeneration(gen, async () => {
      meterAiCost(10)
      await new Promise(res => setTimeout(res, 0))
      expect((await sweepStaleHolds(0)).settled).toMatchObject([{ chargedInr: 30, refundedInr: 870 }])
      // Spent after the sweep settled: not charged.
      meterAiCost(30)
      return 'late'
    })
    expect(r).toEqual({ chargedInr: 30, costInr: 40, result: 'late' })
    expect(trueUpIn).toHaveBeenCalledTimes(1)
    expect(holds.get(KEY)).toMatchObject({ settled_by: 'sweep', charged_inr: '30', cost_inr: '10' })
    expect(usageRows()).toHaveLength(1)
  })
})

describe('estimateGeneration', () => {
  it('gives a typical range in rupees at cost + 50%, never above the cap', () => {
    const e = estimateGeneration('store_site', { capInr: 5000 })
    expect(e).toEqual({ lowInr: 900, highInr: 1425, capInr: 5000 })
    expect(estimateGeneration('store_site', { capInr: 5000, images: true }).highInr).toBe(1485)
    expect(estimateGeneration('store_site', { capInr: 600 }).highInr).toBe(600)
    margin.ai = 2
    expect(estimateGeneration('store_site', { capInr: 5000 })).toMatchObject({ lowInr: 900, highInr: 1425 })
  })

  it('defaults the cap to the site regeneration cap', () => {
    expect(estimateGeneration('store_site').capInr).toBe(1500)
  })
})
