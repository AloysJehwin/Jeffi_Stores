import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('server-only', () => ({}))
const resolveTenantId = vi.hoisted(() => vi.fn())
const keys = vi.hoisted(() => ({
  stockKeyStatus: vi.fn(),
  getStockKeys: vi.fn(),
  saveStockKey: vi.fn(),
  removeStockKey: vi.fn(),
  testStockKey: vi.fn(),
}))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformOwner: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ resolveTenantId }))
vi.mock('@/lib/integrations/stock-keys', () => ({ STOCK_KEY_PROVIDERS: ['pexels', 'pixabay'], ...keys }))

import { GET, POST } from '@admin/app/api/(admin)/admin/settings/providers/stock/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformOwner } from '@/lib/auth/scopes'

const url = 'http://controller.localhost/api/admin/settings/providers/stock'
const KEY = 'test-fake-pexels-key-9999'
const post = (body: unknown) => POST(new NextRequest(url, { method: 'POST', body: JSON.stringify(body) }))

describe('/api/admin/settings/providers/stock', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a', email: 'ops@x', role: 'administrator', scopes: [] } as any)
    vi.mocked(isPlatformOwner).mockReturnValue(true)
    resolveTenantId.mockResolvedValue(null)
    keys.stockKeyStatus.mockResolvedValue({ pexels: true, pixabay: false })
    keys.getStockKeys.mockResolvedValue({ pexels: KEY })
    keys.testStockKey.mockResolvedValue({ ok: true, message: 'Pexels accepted the key.' })
  })

  it('reports which keys are set and never a value', async () => {
    const res = await GET(new NextRequest(url))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toEqual({ keys: { pexels: true, pixabay: false } })
    expect(JSON.stringify(body)).not.toContain(KEY)
  })

  it('is refused on a store and for anyone but the platform owner', async () => {
    resolveTenantId.mockResolvedValue('tenant-1')
    expect((await GET(new NextRequest(url))).status).toBe(403)
    resolveTenantId.mockResolvedValue(null)
    vi.mocked(isPlatformOwner).mockReturnValue(false)
    expect((await post({ action: 'save', provider: 'pexels', key: KEY })).status).toBe(403)
    expect(keys.saveStockKey).not.toHaveBeenCalled()
  })

  it('passes a missing session or scope through', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await GET(new NextRequest(url))).status).toBe(401)
  })

  it('saves a key only after the provider accepts it, and needs settings:write', async () => {
    const res = await post({ action: 'save', provider: 'pexels', key: ` ${KEY} ` })
    expect(res.status).toBe(200)
    expect(keys.testStockKey).toHaveBeenCalledWith('pexels', KEY)
    expect(keys.saveStockKey).toHaveBeenCalledWith('pexels', KEY, 'ops@x')
    expect(vi.mocked(requireAdminScope).mock.calls.at(-1)?.[1]).toBe('settings:write')
    expect(JSON.stringify(await res.json())).not.toContain(KEY)
  })

  it('does not save a key the provider rejects', async () => {
    keys.testStockKey.mockResolvedValue({ ok: false, message: 'Pexels rejected the key.' })
    const res = await post({ action: 'save', provider: 'pexels', key: KEY })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Pexels rejected the key.' })
    expect(keys.saveStockKey).not.toHaveBeenCalled()
  })

  it('tests the stored key, and says when there is none', async () => {
    expect(await (await post({ action: 'test', provider: 'pexels' })).json()).toEqual({ ok: true, message: 'Pexels accepted the key.' })
    expect(keys.testStockKey).toHaveBeenCalledWith('pexels', KEY)
    expect(await (await post({ action: 'test', provider: 'pixabay' })).json()).toEqual({ ok: false, message: 'No key is set.' })
  })

  it('removes a key', async () => {
    const res = await post({ action: 'remove', provider: 'pixabay' })
    expect(res.status).toBe(200)
    expect(keys.removeStockKey).toHaveBeenCalledWith('pixabay', 'ops@x')
  })

  it('rejects an unknown library or a short key', async () => {
    expect((await post({ action: 'save', provider: 'unsplash', key: KEY })).status).toBe(400)
    expect((await post({ action: 'save', provider: 'pexels', key: 'short' })).status).toBe(400)
  })

  it('refuses saving or removing a key off the controller', async () => {
    for (const body of [{ action: 'save', provider: 'pexels', key: KEY }, { action: 'remove', provider: 'pexels' }]) {
      const res = await POST(new NextRequest('http://localhost/api/admin/settings/providers/stock', { method: 'POST', body: JSON.stringify(body) }))
      expect(res.status).toBe(403)
    }
  })
})
