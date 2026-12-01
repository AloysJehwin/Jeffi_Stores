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
  return { WhatsAppConnectError, canManageWhatsApp: vi.fn(), connectWhatsApp: vi.fn(), disconnectWhatsApp: vi.fn(), whatsappConnection: vi.fn() }
})

import { POST, DELETE } from '@admin/app/api/(admin)/admin/settings/whatsapp/connect/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import { WhatsAppConnectError, canManageWhatsApp, connectWhatsApp, disconnectWhatsApp, whatsappConnection } from '@/lib/messaging/meta-connect'

const url = 'http://localhost/api/admin/settings/whatsapp/connect'
const post = (body: unknown) => POST(new NextRequest(url, { method: 'POST', body: JSON.stringify(body) }))
const del = () => DELETE(new NextRequest(url, { method: 'DELETE' }))
const admin = { adminId: 'a1', role: 'owner', scopes: ['settings:write'] }
const body = { code: 'abcdefgh', wabaId: '123456', phoneNumberId: '654321', mode: 'cloud' }

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(authenticateAdmin).mockResolvedValue(admin as any)
  vi.mocked(hasScope).mockReturnValue(true)
  vi.mocked(canManageWhatsApp).mockReturnValue(true)
  vi.mocked(resolveTenantId).mockResolvedValue('store-1' as never)
  vi.mocked(connectWhatsApp).mockResolvedValue({ connected: true } as any)
  vi.mocked(whatsappConnection).mockResolvedValue({ connected: false } as any)
})

describe('POST /api/admin/settings/whatsapp/connect', () => {
  it('401s unauthenticated, 403s without settings:read and for a non-owner', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null)
    expect((await post(body)).status).toBe(401)
    vi.mocked(authenticateAdmin).mockResolvedValue(admin as any)
    vi.mocked(hasScope).mockReturnValue(false)
    expect((await post(body)).status).toBe(403)
    vi.mocked(hasScope).mockReturnValue(true)
    vi.mocked(canManageWhatsApp).mockReturnValue(false)
    expect((await post(body)).status).toBe(403)
    expect(connectWhatsApp).not.toHaveBeenCalled()
  })

  it('rejects an invalid body', async () => {
    expect((await post({ ...body, wabaId: 'abc' })).status).toBe(400)
    expect((await post({ ...body, mode: 'other' })).status).toBe(400)
    expect((await post({ ...body, pin: '12' })).status).toBe(400)
    expect(connectWhatsApp).not.toHaveBeenCalled()
  })

  it('connects the number for the tenant', async () => {
    const res = await post({ ...body, pin: '123456' })
    expect(await res.json()).toEqual({ connection: { connected: true } })
    expect(connectWhatsApp).toHaveBeenCalledWith({ ...body, pin: '123456', tenantId: 'store-1', adminId: 'a1', viewer: { role: 'owner', scopes: ['settings:write'] } })
  })

  it('maps a connect error to its status and anything else to 500', async () => {
    vi.mocked(connectWhatsApp).mockRejectedValueOnce(new WhatsAppConnectError('bad code', 422))
    const res = await post(body)
    expect(res.status).toBe(422)
    expect(await res.json()).toEqual({ error: 'bad code' })
    vi.mocked(connectWhatsApp).mockRejectedValueOnce(new Error('boom'))
    expect((await post(body)).status).toBe(500)
  })
})

describe('DELETE /api/admin/settings/whatsapp/connect', () => {
  it('403s a non-owner', async () => {
    vi.mocked(canManageWhatsApp).mockReturnValue(false)
    expect((await del()).status).toBe(403)
    expect(disconnectWhatsApp).not.toHaveBeenCalled()
  })

  it('disconnects and returns the new connection', async () => {
    const res = await del()
    expect(disconnectWhatsApp).toHaveBeenCalledWith('store-1')
    expect(await res.json()).toEqual({ connection: { connected: false } })
  })

  it('reports a failure', async () => {
    vi.mocked(disconnectWhatsApp).mockRejectedValue(new Error('meta down'))
    const res = await del()
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'meta down' })
  })
})
