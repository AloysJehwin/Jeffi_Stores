import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'

const auth = vi.hoisted(() => ({ authenticateAdmin: vi.fn(), authenticateAnyUser: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => auth)
const tenancy = vi.hoisted(() => ({ resolveTenant: vi.fn(), billingTenantId: vi.fn(), getCurrentTenant: vi.fn(), FLAGSHIP_TENANT_ID: '00000000-0000-0000-0000-000000000000' }))
vi.mock('@/lib/tenancy/tenant-context', () => tenancy)
vi.mock('@/lib/payments/wallet', () => ({ FLAGSHIP_TENANT_ID: '00000000-0000-0000-0000-000000000000' }))

import { proxyAdminMessaging, proxyStandardTemplates } from '@/lib/messaging/proxy'

const fetchMock = vi.fn()
const req = (method = 'GET', body?: string) => new NextRequest('http://localhost/api/x?channel=sms', { method, body })
const claimsOf = () => {
  const [, init] = fetchMock.mock.calls[0]
  return JSON.parse(Buffer.from(String(init.headers.authorization).slice(7).split('.')[0], 'base64url').toString())
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('SERVICE_AUTH_SECRET', 's3cret')
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockResolvedValue(new Response('{"items":[]}', { status: 200, headers: { 'content-type': 'application/json' } }))
  tenancy.resolveTenant.mockResolvedValue({ tenantId: 't-1', slug: 'acme' })
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('proxyStandardTemplates', () => {
  it('401s without a session and 403s anyone but the platform administrator', async () => {
    auth.authenticateAdmin.mockResolvedValue(null)
    expect((await proxyStandardTemplates(req(), '/v2/templates', 'templates:read')).status).toBe(401)
    auth.authenticateAdmin.mockResolvedValue({ adminId: 'a', role: 'super_admin', scopes: ['templates:read'] })
    expect((await proxyStandardTemplates(req(), '/v2/templates', 'templates:read')).status).toBe(403)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('forwards as the platform tenant with the standards claim, whatever host it is called on', async () => {
    auth.authenticateAdmin.mockResolvedValue({ adminId: 'a-1', role: 'administrator', scopes: [] })
    const res = await proxyStandardTemplates(req('POST', '{"slug":"x"}'), '/v2/templates', 'templates:write')
    expect(res.status).toBe(200)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('http://localhost:3101/v2/templates?channel=sms')
    expect(init.method).toBe('POST')
    expect(init.body).toBe('{"slug":"x"}')
    expect(claimsOf()).toMatchObject({ tenantId: '00000000-0000-0000-0000-000000000000', tenantSlug: 'platform', internal: true, standards: true, adminId: 'a-1' })
    expect(tenancy.resolveTenant).not.toHaveBeenCalled()
  })
})

describe('proxyAdminMessaging', () => {
  it('never carries the standards claim', async () => {
    auth.authenticateAdmin.mockResolvedValue({ adminId: 'a-1', role: 'administrator', scopes: [] })
    await proxyAdminMessaging(req(), '/v2/templates', 'templates:read')
    expect(claimsOf()).toMatchObject({ tenantId: 't-1', internal: true })
    expect(claimsOf().standards).toBeUndefined()
  })
})
