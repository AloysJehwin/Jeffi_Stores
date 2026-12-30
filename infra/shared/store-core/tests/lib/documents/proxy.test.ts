import { vi, describe, it, expect, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn(), authenticateAnyUser: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ resolveTenant: vi.fn(), billingTenantId: vi.fn(), getCurrentTenant: vi.fn(), FLAGSHIP_TENANT_ID: '00000000-0000-0000-0000-000000000000' }))
import { authenticateAdmin, authenticateAnyUser } from '@/lib/auth/jwt'
import { resolveTenant } from '@/lib/tenancy/tenant-context'
import { proxyAdminDocs, proxyUserOrAdminDocs } from '@/lib/documents/proxy'

describe('proxyAdminDocs', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    process.env.SERVICE_AUTH_SECRET = 's'
    vi.mocked(resolveTenant).mockResolvedValue({ tenantId: 't1', slug: 'acme', displayName: null, plan: null, infra: null })
  })
  it('401 without admin, 403 without scope', async () => {
    const req = new NextRequest('http://admin-acme.localhost/api/admin/invoices')
    vi.mocked(authenticateAdmin).mockResolvedValue(null)
    expect((await proxyAdminDocs(req, '/admin/invoices', 'invoices:read')).status).toBe(401)
    vi.mocked(authenticateAdmin).mockResolvedValue({ adminId: 'a', role: 'staff', scopes: [] } as any)
    expect((await proxyAdminDocs(req, '/admin/invoices', 'invoices:read')).status).toBe(403)
  })
  it('forwards with a signed service token carrying the admin claims', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } }))
    vi.mocked(authenticateAdmin).mockResolvedValue({ adminId: 'a1', role: 'staff', scopes: ['invoices:read'] } as any)
    const res = await proxyAdminDocs(new NextRequest('http://admin-acme.localhost/api/admin/invoices?page=2'), '/admin/invoices', 'invoices:read')
    expect(res.status).toBe(200)
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toMatch(/\/admin\/invoices\?page=2$/)
    const payload = JSON.parse(Buffer.from(String((init as any).headers.authorization).slice(7).split('.')[0], 'base64url').toString())
    expect(payload).toMatchObject({ tenantId: 't1', tenantSlug: 'acme', adminId: 'a1', internal: true, scopes: ['invoices:read'] })
  })
  it('says whether a customer asks from the business portal, whose orders are more than the shop shows', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('pdf', { status: 200 }))
    fetchMock.mockClear()
    vi.mocked(authenticateAdmin).mockResolvedValue(null)
    const said = async (isBusiness: boolean, headers: Record<string, string> = {}) => {
      vi.mocked(authenticateAnyUser).mockResolvedValue({ userId: 'u1', isBusiness } as any)
      await proxyUserOrAdminDocs(new NextRequest('http://acme.localhost/api/orders/o1/invoice', { headers }), '/orders/o1/invoice')
      const init = fetchMock.mock.calls.at(-1)![1] as any
      const { userId, portal } = JSON.parse(Buffer.from(String(init.headers.authorization).slice(7).split('.')[0], 'base64url').toString())
      return { userId, portal }
    }
    expect(await said(false)).toEqual({ userId: 'u1', portal: undefined })
    expect(await said(true)).toEqual({ userId: 'u1', portal: true })
    expect(await said(false, { 'x-auth-portal': 'business' })).toEqual({ userId: 'u1', portal: true })
  })
})
