import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('server-only', () => ({}))
const resolveTenantId = vi.hoisted(() => vi.fn())
const keys = vi.hoisted(() => ({ stockKeyStatus: vi.fn(), testStockKey: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ resolveTenantId }))
vi.mock('@/lib/integrations/stock-keys', () => ({ STOCK_KEY_PROVIDERS: ['pexels', 'pixabay'], ...keys }))

import { GET, POST } from '@admin/app/api/(admin)/admin/settings/providers/stock/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const url = 'http://controller.localhost/api/admin/settings/providers/stock'
const post = (body: unknown, to = url) => POST(new NextRequest(to, { method: 'POST', body: JSON.stringify(body) }))

describe('/api/admin/settings/providers/stock', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a', email: 'ops@x', role: 'super_admin', scopes: [] } as any)
    vi.mocked(isPlatformAdmin).mockReturnValue(true)
    resolveTenantId.mockResolvedValue(null)
    keys.stockKeyStatus.mockResolvedValue({ keys: { pexels: true, pixabay: false } })
    keys.testStockKey.mockResolvedValue({ ok: true, message: 'Pexels accepted the key.' })
  })

  it('reports which keys are set', async () => {
    const res = await GET(new NextRequest(url))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ keys: { pexels: true, pixabay: false } })
  })

  it('answers 502 when the gateway cannot say', async () => {
    keys.stockKeyStatus.mockResolvedValue({ error: 'The AI gateway did not answer.' })
    const res = await GET(new NextRequest(url))
    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: 'The AI gateway did not answer.' })
  })

  it('is refused on a store, for anyone but the platform owner, and off the controller', async () => {
    resolveTenantId.mockResolvedValue('tenant-1')
    expect((await GET(new NextRequest(url))).status).toBe(403)
    resolveTenantId.mockResolvedValue(null)
    vi.mocked(isPlatformAdmin).mockReturnValue(false)
    expect((await post({ action: 'test', provider: 'pexels' })).status).toBe(403)
    vi.mocked(isPlatformAdmin).mockReturnValue(true)
    const off = 'http://localhost/api/admin/settings/providers/stock'
    expect((await GET(new NextRequest(off))).status).toBe(403)
    expect((await post({ action: 'test', provider: 'pexels' }, off)).status).toBe(403)
    expect(keys.testStockKey).not.toHaveBeenCalled()
  })

  it('passes a missing session or scope through', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await GET(new NextRequest(url))).status).toBe(401)
  })

  it('tests the key in the secrets, with settings:write', async () => {
    const res = await post({ action: 'test', provider: 'pexels' })
    expect(await res.json()).toEqual({ ok: true, message: 'Pexels accepted the key.' })
    expect(keys.testStockKey).toHaveBeenCalledWith('pexels')
    expect(vi.mocked(requireAdminScope).mock.calls.at(-1)?.[1]).toBe('settings:write')
  })

  it('accepts no key: only the test action, for a known library', async () => {
    expect((await post({ action: 'save', provider: 'pexels', key: 'test-fake-key-1234' })).status).toBe(400)
    expect((await post({ action: 'remove', provider: 'pexels' })).status).toBe(400)
    expect((await post({ action: 'test', provider: 'unsplash' })).status).toBe(400)
    expect(keys.testStockKey).not.toHaveBeenCalled()
  })
})
