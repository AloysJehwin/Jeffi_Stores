import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ resolveTenantId: vi.fn() }))
vi.mock('@/lib/messaging/tenant-senders', () => ({ PLATFORM_TENANT_ID: 'platform' }))
vi.mock('@/lib/messaging/meta-connect', () => {
  class WhatsAppConnectError extends Error {
    constructor(message: string, public status = 400) {
      super(message)
    }
  }
  return { WhatsAppConnectError, canManageWhatsApp: vi.fn(), resyncTemplates: vi.fn(), whatsappConnection: vi.fn() }
})

import { POST } from '@admin/app/api/(admin)/admin/settings/whatsapp/templates/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import { WhatsAppConnectError, canManageWhatsApp, resyncTemplates, whatsappConnection } from '@/lib/messaging/meta-connect'

const post = () => POST(new NextRequest('http://localhost/api/admin/settings/whatsapp/templates', { method: 'POST' }))
const admin = { adminId: 'a1', role: 'owner', scopes: ['settings:write'] }

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(authenticateAdmin).mockResolvedValue(admin as any)
  vi.mocked(hasScope).mockReturnValue(true)
  vi.mocked(canManageWhatsApp).mockReturnValue(true)
  vi.mocked(resolveTenantId).mockResolvedValue('store-1' as never)
  vi.mocked(whatsappConnection).mockResolvedValue({ connected: true } as any)
})

describe('POST /api/admin/settings/whatsapp/templates', () => {
  it('401s unauthenticated, 403s without settings:read and for a non-owner', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null)
    expect((await post()).status).toBe(401)
    vi.mocked(authenticateAdmin).mockResolvedValue(admin as any)
    vi.mocked(hasScope).mockReturnValue(false)
    expect((await post()).status).toBe(403)
    vi.mocked(hasScope).mockReturnValue(true)
    vi.mocked(canManageWhatsApp).mockReturnValue(false)
    expect((await post()).status).toBe(403)
    expect(resyncTemplates).not.toHaveBeenCalled()
  })

  it('409s when no number is connected', async () => {
    vi.mocked(whatsappConnection).mockResolvedValue({ connected: false } as any)
    const res = await post()
    expect(res.status).toBe(409)
    expect(resyncTemplates).not.toHaveBeenCalled()
  })

  it('resyncs and returns the connection', async () => {
    const res = await post()
    expect(resyncTemplates).toHaveBeenCalledWith('store-1')
    expect(await res.json()).toEqual({ connection: { connected: true } })
  })

  it('maps a connect error to its status and anything else to 502', async () => {
    vi.mocked(resyncTemplates).mockRejectedValueOnce(new WhatsAppConnectError('rejected', 422))
    const res = await post()
    expect(res.status).toBe(422)
    expect(await res.json()).toEqual({ error: 'rejected' })
    vi.mocked(resyncTemplates).mockRejectedValueOnce(new Error('meta'))
    expect((await post()).status).toBe(502)
  })
})
