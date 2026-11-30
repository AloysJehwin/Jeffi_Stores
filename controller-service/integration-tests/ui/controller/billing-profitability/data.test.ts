import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({
  pool: { tag: 'pool' },
  loadIncome: vi.fn<(...a: any[]) => any>(),
  loadSpend: vi.fn<(...a: any[]) => any>(),
  loadStoreOptions: vi.fn<(...a: any[]) => any>(),
  loadStoreProfit: vi.fn<(...a: any[]) => any>(),
  readStoreAiCosts: vi.fn<(...a: any[]) => any>(),
  getCatalog: vi.fn<(...a: any[]) => any>(),
  loadMessagePricing: vi.fn<(...a: any[]) => any>(),
  estimateFor: vi.fn<(...a: any[]) => any>(),
  usdInr: vi.fn<(...a: any[]) => any>(),
  billSources: vi.fn<(...a: any[]) => any>(),
  listManualBills: vi.fn<(...a: any[]) => any>(),
  DEFAULT_SETTINGS: { margin: 0.4 },
}))
// React.cache ships only in the react-server build; the test runner loads the client one.
vi.mock('react', async orig => ({ ...((await orig()) as object), cache: <T>(fn: T) => fn }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => m.pool }))
vi.mock('@/lib/billing/message-pricing', () => ({ loadMessagePricing: m.loadMessagePricing }))
vi.mock('@/lib/shared/messaging/pricing', () => ({ estimateFor: m.estimateFor }))
vi.mock('@controller/lib/compute/catalog', () => ({ getCatalog: m.getCatalog, DEFAULT_SETTINGS: m.DEFAULT_SETTINGS }))
vi.mock('@jeffi/pricing', () => ({ usdInr: m.usdInr }))
vi.mock('@controller/lib/overviews/profitability', () => ({
  loadIncome: m.loadIncome,
  loadSpend: m.loadSpend,
  loadStoreOptions: m.loadStoreOptions,
  loadStoreProfit: m.loadStoreProfit,
}))
vi.mock('@controller/lib/costs/sources', () => ({ billSources: m.billSources }))
vi.mock('@controller/lib/costs/manual', () => ({ listManualBills: m.listManualBills }))
vi.mock('@controller/lib/overviews/profitability-store-ai', () => ({ readStoreAiCosts: m.readStoreAiCosts }))

import { getBills, getIncome, getSpend, getStoreOptions, getStoreProfit } from '@controller/app/(controller)/controller/billing/_components/profitability/data'

const RANGE = { from: '2026-11-01', to: '2026-11-07' }

beforeEach(() => {
  m.loadIncome.mockResolvedValue('income')
  m.loadSpend.mockResolvedValue('spend')
  m.loadStoreOptions.mockResolvedValue('options')
  m.loadStoreProfit.mockResolvedValue('profit')
  m.readStoreAiCosts.mockResolvedValue('store-ai')
  m.getCatalog.mockResolvedValue({ settings: { margin: 0.3 } })
  m.loadMessagePricing.mockResolvedValue({ marginPct: 20 })
  m.estimateFor.mockImplementation((c: string) => ({ sms: 0.5, whatsapp: 0.8, email: 0.1 })[c as 'sms'])
  m.usdInr.mockReturnValue(83.5)
  m.billSources.mockResolvedValue('sources')
  m.listManualBills.mockResolvedValue('bills')
})

describe('getIncome', () => {
  it('runs on the control-plane pool for all stores (empty tenant becomes null)', async () => {
    expect(await getIncome('2026-11-01', '2026-11-07', '')).toBe('income')
    expect(m.loadIncome).toHaveBeenCalledWith(m.pool, RANGE, null)
  })

  it('scopes to a tenant', async () => {
    await getIncome('2026-11-01', '2026-11-07', 'tenant-1')
    expect(m.loadIncome).toHaveBeenCalledWith(m.pool, RANGE, 'tenant-1')
  })
})

describe('getStoreOptions', () => {
  it('loads the picker list from the pool', async () => {
    expect(await getStoreOptions()).toBe('options')
    expect(m.loadStoreOptions).toHaveBeenCalledWith(m.pool)
  })
})

describe('getSpend', () => {
  it('passes the catalog margin, the message pricing, the rate and the store AI costs', async () => {
    expect(await getSpend('2026-11-01', '2026-11-07', '')).toBe('spend')
    expect(m.readStoreAiCosts).toHaveBeenCalledWith(m.pool, RANGE, { tenantId: null })
    expect(m.loadSpend).toHaveBeenCalledWith(m.pool, RANGE, {
      margin: 0.3,
      messaging: { marginPct: 20, sms: 0.5, whatsapp: 0.8, email: 0.1 },
      usdInr: 83.5,
      tenantId: null,
      storeAi: 'store-ai',
    })
  })

  it('scopes both the store AI read and the spend to a tenant', async () => {
    await getSpend('2026-11-01', '2026-11-07', 'tenant-1')
    expect(m.readStoreAiCosts).toHaveBeenCalledWith(m.pool, RANGE, { tenantId: 'tenant-1' })
    expect(m.loadSpend).toHaveBeenCalledWith(m.pool, RANGE, expect.objectContaining({ tenantId: 'tenant-1', storeAi: 'store-ai' }))
  })

  it('falls back to the default margin when the catalog fails', async () => {
    m.getCatalog.mockRejectedValue(new Error('no catalog'))
    await getSpend('2026-11-01', '2026-11-07', '')
    expect(m.loadSpend).toHaveBeenCalledWith(m.pool, RANGE, expect.objectContaining({ margin: 0.4 }))
  })

  it('leaves messaging undefined when the pricing sheet fails', async () => {
    m.loadMessagePricing.mockRejectedValue(new Error('no sheet'))
    await getSpend('2026-11-01', '2026-11-07', '')
    const opts = m.loadSpend.mock.calls[0][2]
    expect(opts.messaging).toBeUndefined()
    expect(opts.margin).toBe(0.3)
    expect(opts.usdInr).toBe(83.5)
  })
})

describe('getStoreProfit', () => {
  it('feeds the all-stores spend to the per-store loader', async () => {
    expect(await getStoreProfit('2026-11-01', '2026-11-07')).toBe('profit')
    expect(m.loadSpend).toHaveBeenCalledWith(m.pool, RANGE, expect.objectContaining({ tenantId: null }))
    expect(m.loadStoreProfit).toHaveBeenCalledWith(m.pool, RANGE, 'spend')
  })
})

describe('getBills', () => {
  it('pairs the bill sources with the hand-entered bills overlapping the period', async () => {
    expect(await getBills('2026-11-01', '2026-11-07')).toEqual({ sources: 'sources', bills: 'bills' })
    expect(m.billSources).toHaveBeenCalledWith(m.pool)
    expect(m.listManualBills).toHaveBeenCalledWith(m.pool, RANGE)
  })

  it('fails when the hand-entered bills cannot be listed', async () => {
    m.listManualBills.mockRejectedValue(new Error('db down'))
    await expect(getBills('2026-11-01', '2026-11-07')).rejects.toThrow('db down')
  })
})
