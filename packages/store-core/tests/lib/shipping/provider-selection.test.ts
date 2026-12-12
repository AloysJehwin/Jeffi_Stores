import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))
const { mockQueryOne, mockDelhivery, mockShiprocket } = vi.hoisted(() => ({ mockQueryOne: vi.fn(), mockDelhivery: vi.fn(), mockShiprocket: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryMany: vi.fn(), queryOne: mockQueryOne }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ billingTenantId: async () => 't1' }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: vi.fn().mockResolvedValue({ rows: [] }) }) }))
vi.mock('@/lib/integrations/resolve', () => ({
  resolveDelhiveryToken: mockDelhivery,
  resolveShiprocketAuth: mockShiprocket,
  hasOwnDelhiveryToken: vi.fn(),
  hasOwnShiprocketAuth: vi.fn(),
}))
vi.mock('@/lib/shipping/providers/delhivery', () => ({ delhiveryProvider: { id: 'delhivery', label: 'Delhivery' } }))
vi.mock('@/lib/shipping/providers/shiprocket', () => ({ shiprocketProvider: { id: 'shiprocket', label: 'Shiprocket' } }))

import { getProvider, providerForOrder, defaultProvider, enabledProviders, invalidateDefaultProvider } from '@/lib/shipping/providers'

beforeEach(() => {
  vi.clearAllMocks()
  invalidateDefaultProvider()
})

describe('provider selection', () => {
  it('getProvider falls back to Delhivery for unknown ids', () => {
    expect(getProvider('shiprocket').id).toBe('shiprocket')
    expect(getProvider('bogus').id).toBe('delhivery')
    expect(getProvider(null).id).toBe('delhivery')
  })

  it('providerForOrder reads the order row, legacy rows are Delhivery', () => {
    expect(providerForOrder({ shipping_provider: 'shiprocket' }).id).toBe('shiprocket')
    expect(providerForOrder({}).id).toBe('delhivery')
    expect(providerForOrder(null).id).toBe('delhivery')
  })

  it('defaultProvider reads site_settings and falls back to Delhivery', async () => {
    mockQueryOne.mockResolvedValueOnce({ value: 'shiprocket' })
    expect((await defaultProvider()).id).toBe('shiprocket')
    invalidateDefaultProvider()
    mockQueryOne.mockResolvedValueOnce(null)
    expect((await defaultProvider()).id).toBe('delhivery')
  })

  it('enabledProviders lists the carriers whose credentials resolve', async () => {
    mockDelhivery.mockResolvedValue('tok')
    mockShiprocket.mockResolvedValue(null)
    expect((await enabledProviders('t1')).map(p => p.id)).toEqual(['delhivery'])
    mockShiprocket.mockResolvedValue({ email: 'a', password: 'b' })
    expect((await enabledProviders('t1')).map(p => p.id)).toEqual(['delhivery', 'shiprocket'])
  })
})
