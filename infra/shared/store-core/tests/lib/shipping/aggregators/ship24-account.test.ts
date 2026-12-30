import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))
const { mockCreds, mockSave, mockGet, mockDelete } = vi.hoisted(() => ({ mockCreds: vi.fn(), mockSave: vi.fn(), mockGet: vi.fn(), mockDelete: vi.fn() }))
vi.mock('@/lib/integrations/resolve', () => ({ resolveRegistryCourierCreds: mockCreds }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ billingTenantId: async () => 't1' }))
vi.mock('@/lib/crypto/token-cipher', () => ({ encryptToken: (s: string) => `enc:${s}` }))
vi.mock('@/lib/tenant-registry', () => ({ saveIntegrationCredential: mockSave, getIntegrationCredential: mockGet, deleteIntegrationCredential: mockDelete }))

import { saveShip24Account, ship24Account, ship24Summary, withReturnLegs } from '@/lib/shipping/aggregators/ship24-account'

beforeEach(() => {
  vi.clearAllMocks()
  mockGet.mockResolvedValue(null)
})

describe('ship24 account', () => {
  it('reads the store own key only, with no platform env names', async () => {
    mockCreds.mockResolvedValue({ values: { api_key: 'k', webhook_secret: 's' }, isOwn: true })
    expect(await ship24Account('t1')).toEqual({ apiKey: 'k', webhookSecret: 's' })
    expect(mockCreds).toHaveBeenCalledWith('ship24', {}, 't1')
  })

  it('is not connected without a key of the store own, or when the read fails', async () => {
    mockCreds.mockResolvedValueOnce({ values: { api_key: 'platform' }, isOwn: false })
    expect(await ship24Account('t1')).toBeNull()
    mockCreds.mockRejectedValueOnce(new Error('db down'))
    expect(await ship24Account('t1')).toBeNull()
  })

  it('keeps the saved secret when none is typed, and the summary never holds the key', async () => {
    mockCreds.mockResolvedValue({ values: { api_key: 'old', webhook_secret: 'kept' }, isOwn: true })
    await saveShip24Account('t1', { apiKey: ' new ', webhookSecret: '' }, 'owner@x')
    expect(mockSave.mock.calls[0][0]).toMatchObject({ tenantId: 't1', provider: 'courier:ship24', configEnc: 'enc:{"api_key":"new","webhook_secret":"kept"}' })
    const summary = await ship24Summary('t1')
    expect(summary).toMatchObject({ connected: true, webhookSecretSet: true })
    expect(JSON.stringify(summary)).not.toContain('old')
  })

  it('marks a store abroad with Ship24 as hearing of returns, never an Indian one', async () => {
    const de = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false } as any
    mockCreds.mockResolvedValue({ values: { api_key: 'k' }, isOwn: true })
    expect(await withReturnLegs(de)).toMatchObject({ returnLegs: true })
    const india = { ...de, country: 'IN', isIndia: true }
    expect(await withReturnLegs(india)).toBe(india)
    mockCreds.mockResolvedValue({ values: {}, isOwn: false })
    expect((await withReturnLegs(de)).returnLegs).toBeUndefined()
  })
})
