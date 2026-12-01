import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ resolveTenantId: vi.fn() }))
vi.mock('@/lib/messaging/tenant-senders', () => ({ PLATFORM_TENANT_ID: 'platform' }))
vi.mock('@/lib/messaging/meta-connect', () => ({ canManageWhatsApp: vi.fn() }))
vi.mock('@/lib/support/inbox-settings', () => ({ saveInboxSettings: vi.fn() }))

import { PUT } from '@admin/app/api/(admin)/admin/settings/whatsapp/inbox/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import { canManageWhatsApp } from '@/lib/messaging/meta-connect'
import { saveInboxSettings } from '@/lib/support/inbox-settings'

const put = (body: unknown) => PUT(new NextRequest('http://localhost/api/admin/settings/whatsapp/inbox', { method: 'PUT', body: JSON.stringify(body) }))
const admin = { adminId: 'a1', role: 'owner', scopes: ['settings:write'] }
const settings = { autoReply: true, threshold: 0.8, hours: { days: [1, 2, 3], start: '09:00', end: '18:00' }, followUpHours: 24 }

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(authenticateAdmin).mockResolvedValue(admin as any)
  vi.mocked(hasScope).mockReturnValue(true)
  vi.mocked(canManageWhatsApp).mockReturnValue(true)
  vi.mocked(resolveTenantId).mockResolvedValue('store-1' as never)
  vi.mocked(saveInboxSettings).mockImplementation(async s => s as any)
})

describe('PUT /api/admin/settings/whatsapp/inbox', () => {
  it('401s unauthenticated, 403s without settings:read and for a non-owner', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null)
    expect((await put(settings)).status).toBe(401)
    vi.mocked(authenticateAdmin).mockResolvedValue(admin as any)
    vi.mocked(hasScope).mockReturnValue(false)
    expect((await put(settings)).status).toBe(403)
    vi.mocked(hasScope).mockReturnValue(true)
    vi.mocked(canManageWhatsApp).mockReturnValue(false)
    expect((await put(settings)).status).toBe(403)
    expect(saveInboxSettings).not.toHaveBeenCalled()
  })

  it('rejects invalid settings', async () => {
    expect((await put({ ...settings, threshold: 0.2 })).status).toBe(400)
    expect((await put({ ...settings, hours: { days: [], start: '09:00', end: '18:00' } })).status).toBe(400)
    expect((await put({ ...settings, hours: { days: [1], start: '9am', end: '18:00' } })).status).toBe(400)
    expect((await put({ autoReply: true })).status).toBe(400)
    expect(saveInboxSettings).not.toHaveBeenCalled()
  })

  it('saves the settings, hours may be null', async () => {
    const res = await put({ ...settings, hours: null })
    expect(await res.json()).toEqual({ settings: { ...settings, hours: null } })
    expect(saveInboxSettings).toHaveBeenCalledWith({ ...settings, hours: null })
  })
})
