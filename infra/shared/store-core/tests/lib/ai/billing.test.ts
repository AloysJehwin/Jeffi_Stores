import { describe, it, expect, vi, beforeEach } from 'vitest'

const cpQuery = vi.fn()
const margin = vi.hoisted(() => ({ ai: 3 }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: cpQuery }) }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn() }))
vi.mock('@/lib/billing/margins', () => ({ loadMargins: async () => ({ ai: (margin.ai - 1) * 100, shipping: 40 }), marginFactor: (kind: string) => (kind === 'ai' ? margin.ai : 1.4) }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ billingTenantId: vi.fn() }))
vi.mock('@jeffi/wallet', () => ({ debit: vi.fn(), trueUp: vi.fn() }))
vi.mock('@/lib/ai/cost-meter', () => ({ meterAiCost: vi.fn() }))

import { preauthorize, settle, aiChargeInr, platformFunding, runPlatformFunded, runBilledTo, billedTenantId, AiWalletError, __resetAiBillingCache } from '@/lib/ai/billing'
import { query, queryOne } from '@/lib/shared/db'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { debit, trueUp } from '@jeffi/wallet'
import { meterAiCost } from '@/lib/ai/cost-meter'

const TENANT = '11111111-1111-1111-1111-111111111111'
const FLAGSHIP = '00000000-0000-0000-0000-000000000000'
const USAGE = '22222222-2222-2222-2222-222222222222'

const PRICES: Record<string, { provider: string; model: string; cost_inr: string }[]> = {
  'image:image': [
    { provider: 'razer', model: '*', cost_inr: '0.3' },
    { provider: 'google', model: 'gemini-3.1-flash-image', cost_inr: '3.3' },
  ],
  'text:token_1k_in': [{ provider: 'ollama', model: '*', cost_inr: '0.02' }],
  'text:token_1k_out': [{ provider: 'ollama', model: '*', cost_inr: '0.02' }],
  'video:video_second': [{ provider: 'google', model: '*', cost_inr: '8.5' }],
}

const imageInput = { feature: 'social_image', capability: 'image' as const, provider: 'google', model: 'gemini-3.1-flash-image' }

beforeEach(() => {
  vi.clearAllMocks()
  __resetAiBillingCache()
  margin.ai = 3
  cpQuery.mockImplementation(async (_sql: string, [cap, unit]: string[]) => ({ rows: PRICES[`${cap}:${unit}`] ?? [] }))
  vi.mocked(billingTenantId).mockResolvedValue(TENANT)
  vi.mocked(queryOne).mockImplementation(async (sql: string) => {
    if (/INSERT INTO ai_usage/.test(sql)) return { id: USAGE }
    if (/SELECT feature, capability/.test(sql))
      return { feature: 'social_image', capability: 'image', provider: 'google', model: 'gemini-3.1-flash-image', wallet_ref: `ai:${USAGE}` }
    return null
  })
  vi.mocked(query).mockResolvedValue({ rows: [], rowCount: 1 } as any)
  vi.mocked(debit).mockResolvedValue({ ok: true, charged: true, balance: 100 } as any)
  vi.mocked(trueUp).mockResolvedValue(undefined)
})

describe('preauthorize', () => {
  it('prices the estimate at cost × margin and debits the wallet keyed to ai:<usageId>', async () => {
    const r = await preauthorize({ ...imageInput, estimateUnits: [{ type: 'image', qty: 2 }] })
    expect(r).toEqual({ usageId: USAGE, priceInr: 19.8 })
    expect(debit).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: TENANT, amountInr: 19.8, category: 'ai', externalRef: `ai:${USAGE}` })
    )
  })

  it('throws a 402 AiWalletError when the balance cannot pay, and marks the row failed', async () => {
    vi.mocked(debit).mockResolvedValue({ ok: false, error: 'insufficient_balance', balance: 3, needed: 9 } as any)
    const err = await preauthorize({ ...imageInput, estimateUnits: [{ type: 'image', qty: 2 }] }).catch(e => e)
    expect(err).toBeInstanceOf(AiWalletError)
    expect(err.status).toBe(402)
    expect(err.balanceInr).toBe(3)
    expect(err.neededInr).toBe(9)
    expect(vi.mocked(query).mock.calls.some(c => /status = 'failed'/.test(c[0]))).toBe(true)
  })

  it('debits the flagship like any tenant', async () => {
    vi.mocked(billingTenantId).mockResolvedValue(FLAGSHIP)
    const r = await preauthorize({ ...imageInput, estimateUnits: [{ type: 'image', qty: 1 }] })
    expect(r.priceInr).toBe(9.9)
    expect(debit).toHaveBeenCalledWith(expect.objectContaining({ tenantId: FLAGSHIP, amountInr: 9.9 }))
  })

  it('fails closed when the billing tenant cannot be resolved', async () => {
    vi.mocked(billingTenantId).mockRejectedValue(new Error('tenant unavailable'))
    await expect(preauthorize({ ...imageInput, estimateUnits: [{ type: 'image', qty: 1 }] })).rejects.toThrow('tenant unavailable')
    expect(debit).not.toHaveBeenCalled()
  })

  it('does not cache a failed price-list read: no list throws, a stale list keeps serving', async () => {
    cpQuery.mockRejectedValue(new Error('db down'))
    await expect(preauthorize({ ...imageInput, estimateUnits: [{ type: 'image', qty: 1 }] })).rejects.toThrow('ai_price_list unreadable')
    cpQuery.mockImplementation(async (_sql: string, [cap, unit]: string[]) => ({ rows: PRICES[`${cap}:${unit}`] ?? [] }))
    expect((await preauthorize({ ...imageInput, estimateUnits: [{ type: 'image', qty: 1 }] })).priceInr).toBe(9.9)
    vi.useFakeTimers()
    vi.setSystemTime(Date.now() + 10 * 60_000)
    cpQuery.mockRejectedValue(new Error('db down'))
    expect((await preauthorize({ ...imageInput, estimateUnits: [{ type: 'image', qty: 1 }] })).priceInr).toBe(9.9)
    vi.useRealTimers()
  })

  it('follows the AI margin', async () => {
    margin.ai = 2
    expect((await preauthorize({ ...imageInput, estimateUnits: [{ type: 'image', qty: 1 }] })).priceInr).toBe(6.6)
  })

  it('falls back to the provider default row, then the dearest same-capability row, without failing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const razer = await preauthorize({ ...imageInput, provider: 'razer', model: 'sdxl-checkpoint-v9', estimateUnits: [{ type: 'image', qty: 1 }] })
    expect(razer.priceInr).toBe(0.9)
    const unknown = await preauthorize({ ...imageInput, provider: 'newvendor', model: 'x', estimateUnits: [{ type: 'image', qty: 1 }] })
    expect(unknown.priceInr).toBe(9.9)
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })

  it('charges 0 when the capability has no price rows at all', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const r = await preauthorize({ ...imageInput, capability: 'vision', estimateUnits: [{ type: 'call', qty: 1 }] })
    expect(r.priceInr).toBe(0)
    warn.mockRestore()
  })
})

describe('settle', () => {
  it('trues the wallet up to the exact charge (gateway cost × margin)', async () => {
    await settle(USAGE, { units: [{ type: 'image', qty: 3 }], costInr: 9.9, latencyMs: 1200, cache: null, status: 'ok' })
    expect(trueUp).toHaveBeenCalledWith(expect.objectContaining({ tenantId: TENANT, amountInr: 29.7, externalRef: `ai:${USAGE}` }))
    const upd = vi.mocked(query).mock.calls.find(c => /UPDATE ai_usage SET units/.test(c[0]))!
    expect(upd[1]).toEqual([USAGE, JSON.stringify([{ type: 'image', qty: 3 }]), 9.9, 29.7, 1200, null, 'ok', null, 'google', 'gemini-3.1-flash-image'])
    expect(meterAiCost).toHaveBeenCalledWith(9.9)
  })

  it('prices a hold taken before routing by the provider that answered, and leaves metering to the caller', async () => {
    vi.mocked(queryOne).mockImplementation(async (sql: string) =>
      /SELECT feature, capability/.test(sql) ? ({ feature: 'social_image', capability: 'image', provider: 'auto', model: 'auto', wallet_ref: `ai:${USAGE}` } as any) : null
    )
    await settle(USAGE, { provider: 'razer', model: 'sdxl', units: [{ type: 'image', qty: 1 }], costInr: 0, status: 'ok', costMetered: true })
    expect(trueUp).toHaveBeenCalledWith(expect.objectContaining({ amountInr: 0.9 }))
    const upd = vi.mocked(query).mock.calls.find(c => /UPDATE ai_usage SET units/.test(c[0]))!
    expect((upd[1] as unknown[]).slice(-2)).toEqual(['razer', 'sdxl'])
    expect(meterAiCost).not.toHaveBeenCalled()
  })

  it('refunds to 0 on a failed call', async () => {
    await settle(USAGE, { units: [{ type: 'image', qty: 0 }], costInr: 0, status: 'failed', error: 'provider down' })
    expect(trueUp).toHaveBeenCalledWith(expect.objectContaining({ amountInr: 0, externalRef: `ai:${USAGE}` }))
  })

  it('trues the flagship up like any tenant', async () => {
    vi.mocked(billingTenantId).mockResolvedValue(FLAGSHIP)
    await settle(USAGE, { units: [{ type: 'image', qty: 1 }], costInr: 3.3, status: 'ok' })
    expect(trueUp).toHaveBeenCalledWith(expect.objectContaining({ tenantId: FLAGSHIP, amountInr: 9.9 }))
  })

  it('charges the real price when the estimate wrote no ledger row', async () => {
    vi.mocked(queryOne).mockImplementation(async (sql: string) =>
      /SELECT feature, capability/.test(sql) ? ({ feature: 'social_image', capability: 'image', provider: 'google', model: 'gemini-3.1-flash-image', wallet_ref: null } as any) : null
    )
    await settle(USAGE, { units: [{ type: 'image', qty: 2 }], costInr: 6.6, status: 'ok' })
    expect(trueUp).not.toHaveBeenCalled()
    expect(debit).toHaveBeenCalledWith(expect.objectContaining({ tenantId: TENANT, amountInr: 19.8, externalRef: `ai:${USAGE}`, force: true }))
    expect(vi.mocked(query).mock.calls.some(c => /SET wallet_ref/.test(c[0]))).toBe(true)
    expect(vi.mocked(query).mock.calls.some(c => /'unpaid'/.test(c[0]))).toBe(false)
  })

  it('preauthorize then settle nets to the exact charge', async () => {
    const { usageId, priceInr } = await preauthorize({ ...imageInput, estimateUnits: [{ type: 'image', qty: 1 }] })
    expect(priceInr).toBe(9.9)
    await settle(usageId, { units: [{ type: 'image', qty: 2 }], costInr: 6.6, status: 'ok' })
    expect(debit).toHaveBeenCalledTimes(1)
    expect(vi.mocked(trueUp).mock.calls[0][0].amountInr).toBe(19.8)
  })
})

describe('settle cost basis', () => {
  const lastUpdate = () => vi.mocked(query).mock.calls.filter(c => /UPDATE ai_usage SET units/.test(c[0])).at(-1)![1] as unknown[]

  it('charges the gateway costInr × 3, storing cost_inr = costInr and price_inr = cost × 3', async () => {
    await settle(USAGE, { units: [{ type: 'image', qty: 1 }], costInr: 1, status: 'ok' })
    expect(trueUp).toHaveBeenCalledWith(expect.objectContaining({ tenantId: TENANT, amountInr: 3 }))
    expect(lastUpdate().slice(2, 4)).toEqual([1, 3])
  })

  it('with costInr 0 (a cache hit) charges the price list cost × units × 3', async () => {
    await settle(USAGE, { units: [{ type: 'image', qty: 2 }], costInr: 0, status: 'ok' })
    expect(lastUpdate().slice(2, 4)).toEqual([0, 19.8])
  })

  it('a missing row prices at the dearest row, whatever order the list comes back in', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const unknown = { units: [{ type: 'image' as const, qty: 1 }], costInr: 0, status: 'ok' as const, provider: 'newvendor', model: 'x' }
    await settle(USAGE, unknown)
    expect(lastUpdate()[3]).toBe(9.9)
    __resetAiBillingCache()
    cpQuery.mockImplementation(async (_sql: string, [cap, unit]: string[]) => ({ rows: [...(PRICES[`${cap}:${unit}`] ?? [])].reverse() }))
    await settle(USAGE, unknown)
    expect(lastUpdate()[3]).toBe(9.9)
    warn.mockRestore()
  })

  it("holds at the dearest row for provider 'auto', without warning", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect((await preauthorize({ ...imageInput, provider: 'auto', model: 'auto', estimateUnits: [{ type: 'image', qty: 1 }] })).priceInr).toBe(9.9)
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  it('counts a platform budget in what the platform pays, not in the price with its margin', async () => {
    const funding = await runPlatformFunded('x', 10, async () => {
      await settle(USAGE, { units: [{ type: 'image', qty: 1 }], costInr: 2, status: 'ok' })
      expect(lastUpdate().slice(2, 4)).toEqual([2, 6])
      await settle(USAGE, { units: [{ type: 'image', qty: 1 }], costInr: 5, status: 'failed' })
      return platformFunding()
    })
    expect(funding).toEqual({ remainingInr: 8, spentInr: 2 })
    expect(trueUp).not.toHaveBeenCalled()
  })

  it('takes no wallet hold inside a platform-funded run', async () => {
    await runPlatformFunded('x', 10, () => preauthorize({ ...imageInput, estimateUnits: [{ type: 'image', qty: 1 }] }))
    expect(debit).not.toHaveBeenCalled()
  })
})

describe('aiChargeInr', () => {
  const units = [{ type: 'image' as const, qty: 1 }]

  it('is cost × margin: the gateway cost when given, else the price list', async () => {
    expect(await aiChargeInr('image', 'google', 'gemini-3.1-flash-image', units, 1)).toBe(3)
    expect(await aiChargeInr('image', 'google', 'gemini-3.1-flash-image', units)).toBe(9.9)
  })

  it('is 0 inside runPlatformFunded with a walletRef, since the generation is charged once', async () => {
    const inside = await runPlatformFunded('x', 100, () => aiChargeInr('image', 'google', 'gemini-3.1-flash-image', units, 3.3), 'aigen:site:abc')
    expect(inside).toBe(0)
  })
})

describe('runBilledTo (store work outside its own request scope)', () => {
  const text = { feature: 'enrichment', capability: 'text' as const, provider: 'ollama', model: 'm', estimateUnits: [{ type: 'token_1k_in' as const, qty: 1 }] }
  const OTHER = '33333333-3333-4333-8333-333333333333'

  it('charges the named store even when the request resolves to the flagship', async () => {
    vi.mocked(billingTenantId).mockResolvedValue(FLAGSHIP)
    const r = await runBilledTo(OTHER, () => preauthorize(text))
    expect(r.priceInr).toBeCloseTo(0.06, 4)
    expect(debit).toHaveBeenCalledWith(expect.objectContaining({ tenantId: OTHER, amountInr: 0.06 }))
    const insert = vi.mocked(queryOne).mock.calls.find(c => /INSERT INTO ai_usage/.test(c[0]))!
    expect(insert[1]).toContain(`tenant:${OTHER}`)
    expect(billingTenantId).not.toHaveBeenCalled()
  })

  it('preauthorizes media against the named store, and the scope ends with the call', async () => {
    vi.mocked(billingTenantId).mockResolvedValue(FLAGSHIP)
    await runBilledTo(OTHER, async () => {
      expect(billedTenantId()).toBe(OTHER)
      await preauthorize({ ...imageInput, estimateUnits: [{ type: 'image', qty: 1 }] })
    })
    expect(debit).toHaveBeenCalledWith(expect.objectContaining({ tenantId: OTHER, amountInr: 9.9 }))
    expect(billedTenantId()).toBeNull()
  })
})
