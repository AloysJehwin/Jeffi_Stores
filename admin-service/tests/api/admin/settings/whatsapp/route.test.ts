import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ resolveTenantId: vi.fn() }))
vi.mock('@/lib/messaging/tenant-senders', () => ({ PLATFORM_TENANT_ID: 'platform' }))
vi.mock('@/lib/messaging/meta-connect', () => ({ canManageWhatsApp: vi.fn(), whatsappConnection: vi.fn() }))
vi.mock('@/lib/support/inbox-settings', () => ({ getInboxSettings: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/settings/whatsapp/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import { whatsappConnection } from '@/lib/messaging/meta-connect'
import { getInboxSettings } from '@/lib/support/inbox-settings'

const get = () => GET(new NextRequest('http://localhost/api/admin/settings/whatsapp'))
const admin = { adminId: 'a1', role: 'admin', scopes: ['settings:read'] }

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(authenticateAdmin).mockResolvedValue(admin as any)
  vi.mocked(hasScope).mockReturnValue(true)
  vi.mocked(resolveTenantId).mockResolvedValue('store-1' as never)
  vi.mocked(whatsappConnection).mockResolvedValue({ connected: true } as any)
  vi.mocked(getInboxSettings).mockResolvedValue({ autoReply: false } as any)
})

describe('GET /api/admin/settings/whatsapp', () => {
  it('401s unauthenticated and 403s without settings:read', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null)
    expect((await get()).status).toBe(401)
    vi.mocked(authenticateAdmin).mockResolvedValue(admin as any)
    vi.mocked(hasScope).mockReturnValue(false)
    expect((await get()).status).toBe(403)
    expect(hasScope).toHaveBeenCalledWith('admin', ['settings:read'], 'settings:read')
    expect(whatsappConnection).not.toHaveBeenCalled()
  })

  it('returns the connection and the inbox settings', async () => {
    const res = await get()
    expect(await res.json()).toEqual({ connection: { connected: true }, settings: { autoReply: false } })
    expect(whatsappConnection).toHaveBeenCalledWith('store-1', { role: 'admin', scopes: ['settings:read'] })
  })

  it('falls back to the platform tenant when none resolves', async () => {
    vi.mocked(resolveTenantId).mockRejectedValue(new Error('no tenant'))
    await get()
    expect(whatsappConnection).toHaveBeenCalledWith('platform', expect.anything())
  })
})
