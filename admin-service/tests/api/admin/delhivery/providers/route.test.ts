import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const { mockStates } = vi.hoisted(() => ({ mockStates: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ billingTenantId: async () => 't1' }))
vi.mock('@/lib/shipping/providers', () => ({
  PROVIDER_IDS: ['delhivery', 'shiprocket'],
  getProvider: (id: string) => ({ id, label: id === 'shiprocket' ? 'Shiprocket' : 'Delhivery', capabilities: {} }),
  providerStates: mockStates,
  defaultProvider: async () => ({ id: 'delhivery' }),
}))

import * as route from '@admin/app/api/(admin)/admin/delhivery/providers/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'

const { GET } = route
const req = () => new NextRequest('https://acme.jeffistores.in/api/admin/delhivery/providers')

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(authenticateAdmin).mockResolvedValue({ adminId: 'a', role: 'manager', scopes: [] } as any)
  vi.mocked(hasScope).mockReturnValue(true)
  mockStates.mockResolvedValue({ delhivery: 'platform', shiprocket: 'not_connected' })
})

describe('/api/admin/delhivery/providers', () => {
  it('401s and 403s', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null as any)
    expect((await GET(req())).status).toBe(401)
    vi.mocked(authenticateAdmin).mockResolvedValue({ adminId: 'a', role: 'm', scopes: [] } as any)
    vi.mocked(hasScope).mockReturnValue(false)
    expect((await GET(req())).status).toBe(403)
    expect(hasScope).toHaveBeenCalledWith('m', [], 'delhivery:read')
  })

  it('GET returns each carrier and how it is connected', async () => {
    const body = await (await GET(req())).json()
    expect(body.defaultProvider).toBe('delhivery')
    expect(body.providers.map((p: any) => [p.id, p.label, p.state])).toEqual([
      ['delhivery', 'Delhivery', 'platform'],
      ['shiprocket', 'Shiprocket', 'not_connected'],
    ])
  })

  it('is read-only: settings moved to the controller', () => {
    expect((route as any).PATCH).toBeUndefined()
  })
})
