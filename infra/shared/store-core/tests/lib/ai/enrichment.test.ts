import { describe, it, expect, vi, beforeEach } from 'vitest'

const { cpQuery, charge, billed } = vi.hoisted(() => ({ cpQuery: vi.fn(), charge: vi.fn(), billed: vi.fn<() => string | null>(() => null) }))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: cpQuery }) }))
vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ billingTenantId: vi.fn(async () => 'store-1') }))
vi.mock('@/lib/ai/billing', () => ({ aiChargeInr: charge, billedTenantId: billed }))

import { getEnrichment, enrichmentOn, assertEnrichmentOn, setEnrichment, enrichmentQuote, invalidateEnrichment, EnrichmentOffError, TYPICAL_ENRICH_UNITS } from '@/lib/ai/enrichment'
import { queryOne } from '@/lib/shared/db'

const row = (enabled: boolean) => ({ rows: [{ enabled, price_ack_inr: '0.4200', changed_by: 'owner@shop.in', changed_at: '2026-12-17T10:00:00Z' }] })

beforeEach(() => {
  vi.clearAllMocks()
  invalidateEnrichment()
  billed.mockReturnValue(null)
})

describe('enrichment switch', () => {
  it('is off with no row, and reads the store row when there is one', async () => {
    cpQuery.mockResolvedValueOnce({ rows: [] })
    expect(await enrichmentOn()).toBe(false)
    invalidateEnrichment()
    cpQuery.mockResolvedValueOnce(row(true))
    expect(await getEnrichment()).toEqual({ enabled: true, priceAckInr: 0.42, changedBy: 'owner@shop.in', changedAt: '2026-12-17T10:00:00.000Z' })
    expect(cpQuery.mock.calls[1][1]).toEqual(['store-1'])
  })

  it('fails closed when the control plane cannot be read', async () => {
    cpQuery.mockRejectedValueOnce(new Error('down'))
    expect(await enrichmentOn()).toBe(false)
  })

  it('reads the billed store first (runBilledTo), then an explicit tenant', async () => {
    billed.mockReturnValue('ws-9')
    cpQuery.mockResolvedValue(row(true))
    await enrichmentOn()
    expect(cpQuery.mock.calls[0][1]).toEqual(['ws-9'])
    await enrichmentOn('t-explicit')
    expect(cpQuery.mock.calls[1][1]).toEqual(['t-explicit'])
  })

  it('caches per store for 30 seconds', async () => {
    cpQuery.mockResolvedValue(row(true))
    await enrichmentOn()
    await enrichmentOn()
    expect(cpQuery).toHaveBeenCalledTimes(1)
  })

  it('assertEnrichmentOn throws a 403 EnrichmentOffError while off', async () => {
    cpQuery.mockResolvedValue(row(false))
    const err = await assertEnrichmentOn().catch(e => e)
    expect(err).toBeInstanceOf(EnrichmentOffError)
    expect(err.status).toBe(403)
    expect(err.code).toBe('enrichment_off')
  })

  it('setEnrichment upserts and clears the cache', async () => {
    cpQuery.mockResolvedValue(row(false))
    await enrichmentOn()
    await setEnrichment('store-1', true, 'owner@shop.in', 0.42)
    expect(cpQuery.mock.calls[1][0]).toMatch(/ON CONFLICT \(tenant_id\)/)
    expect(cpQuery.mock.calls[1][1]).toEqual(['store-1', true, 0.42, 'owner@shop.in'])
    await enrichmentOn()
    expect(cpQuery).toHaveBeenCalledTimes(3)
  })
})

describe('enrichmentQuote', () => {
  it('prices one call from the enrichment model that has a per-call price', async () => {
    cpQuery.mockResolvedValueOnce({ rows: [{ provider: 'anthropic', model: 'claude-haiku-5-5' }] })
    vi.mocked(queryOne).mockResolvedValueOnce({ calls: '12', avg: '0.3812' })
    charge.mockResolvedValueOnce(0.456)
    expect(await enrichmentQuote()).toEqual({ perCallInr: 0.46, basis: 'call', recentAvgInr: 0.38, recentCalls: 12 })
    expect(charge).toHaveBeenCalledWith('text', 'anthropic', 'claude-haiku-5-5', [{ type: 'call', qty: 1 }])
  })

  it('estimates from a typical call at the dearest text price when no per-call price is set', async () => {
    cpQuery.mockResolvedValueOnce({ rows: [] })
    vi.mocked(queryOne).mockResolvedValueOnce({ calls: '0', avg: null })
    charge.mockResolvedValueOnce(0.9)
    expect(await enrichmentQuote()).toEqual({ perCallInr: 0.9, basis: 'tokens', recentAvgInr: null, recentCalls: 0 })
    expect(charge).toHaveBeenCalledWith('text', 'auto', 'auto', TYPICAL_ENRICH_UNITS)
  })
})
