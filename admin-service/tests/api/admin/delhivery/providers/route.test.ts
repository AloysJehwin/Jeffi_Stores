import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const { mockStates, mockQuery, mockQueryMany } = vi.hoisted(() => ({ mockStates: vi.fn(), mockQuery: vi.fn(), mockQueryMany: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: mockQuery, queryMany: mockQueryMany, queryOne: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ billingTenantId: async () => 't1' }))
vi.mock('@/lib/shipping/providers', () => ({
  DEFAULT_PROVIDER_KEY: 'default_shipping_provider',
  PROVIDER_IDS: ['delhivery', 'shiprocket'],
  SHIPROCKET_COURIER_RULE_KEY: 'shiprocket_courier_rule',
  SHIPROCKET_WEBHOOK_TOKEN_KEY: 'shiprocket_webhook_token',
  getProvider: (id: string) => ({ id, label: id === 'shiprocket' ? 'Shiprocket' : 'Delhivery', capabilities: {} }),
  invalidateDefaultProvider: vi.fn(),
  providerStates: mockStates,
}))
vi.mock('@/lib/shipping/providers/shiprocket', () => ({ parseCourierRule: (v: unknown) => v || 'recommended' }))

import { GET, PATCH } from '@admin/app/api/(admin)/admin/delhivery/providers/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'

const req = (method: string, body?: unknown) =>
  new NextRequest('https://acme.jeffistores.in/api/admin/delhivery/providers', { method, body: body ? JSON.stringify(body) : undefined })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(authenticateAdmin).mockResolvedValue({ adminId: 'a', role: 'manager', scopes: [] } as any)
  vi.mocked(hasScope).mockReturnValue(true)
  mockStates.mockResolvedValue({ delhivery: 'platform', shiprocket: 'not_connected' })
  mockQueryMany.mockResolvedValue([])
  mockQuery.mockResolvedValue({ rows: [] })
})

describe('/api/admin/delhivery/providers', () => {
  it('401s and 403s', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null as any)
    expect((await GET(req('GET'))).status).toBe(401)
    vi.mocked(authenticateAdmin).mockResolvedValue({ adminId: 'a', role: 'm', scopes: [] } as any)
    vi.mocked(hasScope).mockReturnValue(false)
    expect((await GET(req('GET'))).status).toBe(403)
    expect((await PATCH(req('PATCH', {}))).status).toBe(403)
    expect(hasScope).toHaveBeenCalledWith('m', [], 'delhivery:write')
  })

  it('GET returns connection states, default and webhook url', async () => {
    const body = await (await GET(req('GET'))).json()
    expect(body.defaultProvider).toBe('delhivery')
    expect(body.providers.map((p: any) => [p.id, p.state])).toEqual([['delhivery', 'platform'], ['shiprocket', 'not_connected']])
    expect(body.webhook.url).toBe('https://acme.jeffistores.in/api/webhooks/shiprocket')
  })

  it('PATCH refuses a default that is not connected', async () => {
    expect((await PATCH(req('PATCH', { defaultProvider: 'shiprocket' }))).status).toBe(422)
    expect(mockQuery).not.toHaveBeenCalled()
  })

  it('PATCH validates the courier rule and saves the settings', async () => {
    expect((await PATCH(req('PATCH', { courierRule: 'bogus' }))).status).toBe(400)
    const res = await PATCH(req('PATCH', { defaultProvider: 'delhivery', courierRule: 'cheapest' }))
    expect(res.status).toBe(200)
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO site_settings'), ['shiprocket_courier_rule', 'cheapest'])
  })

  it('PATCH can mint a webhook token, returned once', async () => {
    const body = await (await PATCH(req('PATCH', { generateWebhookToken: true }))).json()
    expect(body.generatedWebhookToken).toMatch(/^[0-9a-f]{48}$/)
  })
})
