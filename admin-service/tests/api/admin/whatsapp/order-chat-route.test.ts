import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// "Text on WhatsApp" on an order: scopes, the body rule and the error shapes. The lib has its own logic; it is mocked.

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn(), authenticateAnyUser: vi.fn(), authenticateBusiness: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn(), isPlatformOwner: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/support/http', async orig => ({ ...(await orig<typeof import('@/lib/support/http')>()), agentRef: async () => ({ adminId: 'admin-1', name: 'Asha', lang: 'en' }) }))
vi.mock('@/lib/whatsapp/order-chat', async orig => ({ ...(await orig<typeof import('@/lib/whatsapp/order-chat')>()), orderChatInfo: vi.fn(), textOrderOnWhatsApp: vi.fn() }))

import * as route from '@admin/app/api/(admin)/admin/whatsapp/order-chat/[orderId]/route'

import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { InboxError, windowClosed } from '@/lib/support/inbox/errors'
import { orderChatInfo, textOrderOnWhatsApp } from '@/lib/whatsapp/order-chat'

const OID = '33333333-3333-4333-8333-333333333333'
const PARAMS = { params: Promise.resolve({ orderId: OID }) }
const req = (method: 'GET' | 'POST', body?: unknown) =>
  new NextRequest(`http://localhost/api/admin/whatsapp/order-chat/${OID}`, {
    method,
    ...(body !== undefined ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  })
const admin = (scopes: string[]) => ({ adminId: 'admin-1', email: 'a@x.in', role: 'admin', scopes })
const ALL = ['whatsapp:read', 'whatsapp:write', 'orders:read']
const SENT = { sessionId: 's-1', href: '/admin/whatsapp?c=s-1', message: {}, sent: 'text' }

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(authenticateAdmin).mockResolvedValue(admin(ALL) as any)
  vi.mocked(hasScope).mockImplementation(((_r: string, scopes: string[], scope: string) => scopes.includes(scope)) as any)
})

describe('GET order-chat', () => {
  it('401 without an admin, 403 without whatsapp:read or orders:read', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValueOnce(null)
    expect((await route.GET(req('GET'), PARAMS)).status).toBe(401)
    vi.mocked(authenticateAdmin).mockResolvedValueOnce(admin(['orders:read']) as any)
    expect((await route.GET(req('GET'), PARAMS)).status).toBe(403)
    vi.mocked(authenticateAdmin).mockResolvedValueOnce(admin(['whatsapp:read']) as any)
    expect((await route.GET(req('GET'), PARAMS)).status).toBe(403)
    expect(orderChatInfo).not.toHaveBeenCalled()
  })

  it('returns the chat info for the order', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(admin(['whatsapp:read', 'orders:read']) as any)
    vi.mocked(orderChatInfo).mockResolvedValue({ state: 'no_number', setupHref: '/admin/whatsapp' } as any)
    const res = await route.GET(req('GET'), PARAMS)
    expect(res.status).toBe(200)
    expect((await res.json()).state).toBe('no_number')
    expect(orderChatInfo).toHaveBeenCalledWith(OID)
  })

  it('passes the lib’s errors through and hides anything else', async () => {
    vi.mocked(orderChatInfo).mockRejectedValueOnce(new InboxError('Order not found', 404))
    expect((await route.GET(req('GET'), PARAMS)).status).toBe(404)
    vi.mocked(orderChatInfo).mockRejectedValueOnce(new Error('db down'))
    const boom = await route.GET(req('GET'), PARAMS)
    expect(boom.status).toBe(500)
    expect((await boom.json()).error).not.toMatch(/db down/)
  })
})

describe('POST order-chat', () => {
  it('401 without an admin, 403 without whatsapp:write or orders:read', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValueOnce(null)
    expect((await route.POST(req('POST', { text: 'Hi' }), PARAMS)).status).toBe(401)
    vi.mocked(authenticateAdmin).mockResolvedValueOnce(admin(['whatsapp:read', 'orders:read']) as any)
    expect((await route.POST(req('POST', { text: 'Hi' }), PARAMS)).status).toBe(403)
    vi.mocked(authenticateAdmin).mockResolvedValueOnce(admin(['whatsapp:write']) as any)
    expect((await route.POST(req('POST', { text: 'Hi' }), PARAMS)).status).toBe(403)
    expect(textOrderOnWhatsApp).not.toHaveBeenCalled()
  })

  it('needs a message or a template', async () => {
    expect((await route.POST(req('POST', {}), PARAMS)).status).toBe(400)
    expect((await route.POST(req('POST', { text: '   ' }), PARAMS)).status).toBe(400)
    expect(textOrderOnWhatsApp).not.toHaveBeenCalled()
  })

  it('sends the text as the signed-in agent', async () => {
    vi.mocked(textOrderOnWhatsApp).mockResolvedValue(SENT as any)
    const res = await route.POST(req('POST', { text: ' Your order ships today. ' }), PARAMS)
    expect(res.status).toBe(200)
    expect((await res.json()).href).toBe('/admin/whatsapp?c=s-1')
    expect(textOrderOnWhatsApp).toHaveBeenCalledWith(expect.objectContaining({ adminId: 'admin-1' }), OID, { text: 'Your order ships today.' })
  })

  it('sends a template with its values and the text kept as a note', async () => {
    vi.mocked(textOrderOnWhatsApp).mockResolvedValue({ ...SENT, sent: 'template' } as any)
    const body = { template: { slug: 'chat/start', variables: { '1': 'Asha', '2': 'your order #1001' } }, text: 'Ships today' }
    expect((await route.POST(req('POST', body), PARAMS)).status).toBe(200)
    expect(vi.mocked(textOrderOnWhatsApp).mock.calls[0][2]).toEqual(body)
  })

  it('answers 409 window_closed and the refusals as they are, anything else as a generic 500', async () => {
    vi.mocked(textOrderOnWhatsApp).mockRejectedValueOnce(windowClosed())
    const closed = await route.POST(req('POST', { text: 'Hi' }), PARAMS)
    expect(closed.status).toBe(409)
    expect((await closed.json()).code).toBe('window_closed')
    vi.mocked(textOrderOnWhatsApp).mockRejectedValueOnce(new InboxError('No number linked', 409, 'no_number'))
    const refused = await route.POST(req('POST', { text: 'Hi' }), PARAMS)
    expect(refused.status).toBe(409)
    expect((await refused.json()).code).toBe('no_number')
    vi.mocked(textOrderOnWhatsApp).mockRejectedValueOnce(new Error('db down'))
    const boom = await route.POST(req('POST', { text: 'Hi' }), PARAMS)
    expect(boom.status).toBe(500)
    expect((await boom.json()).error).not.toMatch(/db down/)
  })
})
