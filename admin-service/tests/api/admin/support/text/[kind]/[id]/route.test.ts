import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// "Text on WhatsApp" on a record: scopes, the body rule and the error shapes. The lib has its own logic; it is mocked.

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn(), authenticateAnyUser: vi.fn(), authenticateBusiness: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn(), isPlatformOwner: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/support/http', async orig => ({ ...(await orig<typeof import('@/lib/support/http')>()), agentRef: async () => ({ adminId: 'admin-1', name: 'Asha', lang: 'en' }) }))
vi.mock('@/lib/support/text/record-chat', () => ({ recordChatInfo: vi.fn(), textRecord: vi.fn() }))

import * as route from '@admin/app/api/(admin)/admin/support/text/[kind]/[id]/route'

import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { InboxError, windowClosed } from '@/lib/support/inbox/errors'
import { recordChatInfo, textRecord } from '@/lib/support/text/record-chat'
import { TEXT_KINDS, TEXT_SCOPE } from '@/lib/support/text/types'

const OID = '33333333-3333-4333-8333-333333333333'
const on = (kind: string) => ({ params: Promise.resolve({ kind, id: OID }) })
const PARAMS = on('order')
const req = (method: 'GET' | 'POST', body?: unknown) =>
  new NextRequest(`http://localhost/api/admin/support/text/order/${OID}`, {
    method,
    ...(body !== undefined ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  })
const admin = (scopes: string[]) => ({ adminId: 'admin-1', email: 'a@x.in', role: 'admin', scopes })
const ALL = ['customers:read', 'customers:write', 'orders:read']
const SENT = { sessionId: 's-1', href: '/admin/support?s=s-1', message: {}, sent: 'text' }

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(authenticateAdmin).mockResolvedValue(admin(ALL) as any)
  vi.mocked(hasScope).mockImplementation(((_r: string, scopes: string[], scope: string) => scopes.includes(scope)) as any)
})

describe('GET text on WhatsApp', () => {
  it('401 without an admin, 403 without customers:read or orders:read', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValueOnce(null)
    expect((await route.GET(req('GET'), PARAMS)).status).toBe(401)
    vi.mocked(authenticateAdmin).mockResolvedValueOnce(admin(['orders:read']) as any)
    expect((await route.GET(req('GET'), PARAMS)).status).toBe(403)
    vi.mocked(authenticateAdmin).mockResolvedValueOnce(admin(['customers:read']) as any)
    expect((await route.GET(req('GET'), PARAMS)).status).toBe(403)
    expect(recordChatInfo).not.toHaveBeenCalled()
  })

  it('asks for the read permission of the record it is opened on, and knows no other kind', async () => {
    vi.mocked(recordChatInfo).mockResolvedValue({ state: 'ready' } as any)
    for (const kind of TEXT_KINDS) {
      vi.mocked(authenticateAdmin).mockResolvedValueOnce(admin(['customers:read', TEXT_SCOPE[kind]]) as any)
      expect((await route.GET(req('GET'), on(kind))).status, kind).toBe(200)
      if (TEXT_SCOPE[kind] === 'customers:read') continue
      vi.mocked(authenticateAdmin).mockResolvedValueOnce(admin(['customers:read', 'whatsapp:read']) as any)
      expect((await route.GET(req('GET'), on(kind))).status, kind).toBe(403)
    }
    expect((await route.GET(req('GET'), on('toString'))).status).toBe(404)
  })

  it('returns the chat info for the order', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(admin(['customers:read', 'orders:read']) as any)
    vi.mocked(recordChatInfo).mockResolvedValue({ state: 'no_number', setupHref: '/admin/settings?tab=numbers' } as any)
    const res = await route.GET(req('GET'), PARAMS)
    expect(res.status).toBe(200)
    expect((await res.json()).state).toBe('no_number')
    expect(recordChatInfo).toHaveBeenCalledWith('order', OID)
  })

  it('passes the lib’s errors through and hides anything else', async () => {
    vi.mocked(recordChatInfo).mockRejectedValueOnce(new InboxError('Order not found', 404))
    expect((await route.GET(req('GET'), PARAMS)).status).toBe(404)
    vi.mocked(recordChatInfo).mockRejectedValueOnce(new Error('db down'))
    const boom = await route.GET(req('GET'), PARAMS)
    expect(boom.status).toBe(500)
    expect((await boom.json()).error).not.toMatch(/db down/)
  })
})

describe('POST text on WhatsApp', () => {
  it('401 without an admin, 403 without customers:write or orders:read', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValueOnce(null)
    expect((await route.POST(req('POST', { text: 'Hi' }), PARAMS)).status).toBe(401)
    vi.mocked(authenticateAdmin).mockResolvedValueOnce(admin(['customers:read', 'orders:read']) as any)
    expect((await route.POST(req('POST', { text: 'Hi' }), PARAMS)).status).toBe(403)
    vi.mocked(authenticateAdmin).mockResolvedValueOnce(admin(['customers:write']) as any)
    expect((await route.POST(req('POST', { text: 'Hi' }), PARAMS)).status).toBe(403)
    expect(textRecord).not.toHaveBeenCalled()
  })

  it('needs a message or a template', async () => {
    expect((await route.POST(req('POST', {}), PARAMS)).status).toBe(400)
    expect((await route.POST(req('POST', { text: '   ' }), PARAMS)).status).toBe(400)
    expect(textRecord).not.toHaveBeenCalled()
  })

  it('sends the text as the signed-in agent', async () => {
    vi.mocked(textRecord).mockResolvedValue(SENT as any)
    const res = await route.POST(req('POST', { text: ' Your order ships today. ' }), PARAMS)
    expect(res.status).toBe(200)
    expect((await res.json()).href).toBe('/admin/support?s=s-1')
    expect(textRecord).toHaveBeenCalledWith(expect.objectContaining({ adminId: 'admin-1' }), 'order', OID, { text: 'Your order ships today.' })
  })

  it('sends a template with its values and the text kept as a note', async () => {
    vi.mocked(textRecord).mockResolvedValue({ ...SENT, sent: 'template' } as any)
    const body = { template: { slug: 'chat/start', variables: { '1': 'Asha', '2': 'your order #1001' } }, text: 'Ships today' }
    expect((await route.POST(req('POST', body), PARAMS)).status).toBe(200)
    expect(vi.mocked(textRecord).mock.calls[0][3]).toEqual(body)
  })

  it('answers 409 window_closed and the refusals as they are, anything else as a generic 500', async () => {
    vi.mocked(textRecord).mockRejectedValueOnce(windowClosed())
    const closed = await route.POST(req('POST', { text: 'Hi' }), PARAMS)
    expect(closed.status).toBe(409)
    expect((await closed.json()).code).toBe('window_closed')
    vi.mocked(textRecord).mockRejectedValueOnce(new InboxError('No number linked', 409, 'no_number'))
    const refused = await route.POST(req('POST', { text: 'Hi' }), PARAMS)
    expect(refused.status).toBe(409)
    expect((await refused.json()).code).toBe('no_number')
    vi.mocked(textRecord).mockRejectedValueOnce(new Error('db down'))
    const boom = await route.POST(req('POST', { text: 'Hi' }), PARAMS)
    expect(boom.status).toBe(500)
    expect((await boom.json()).error).not.toMatch(/db down/)
  })
})
