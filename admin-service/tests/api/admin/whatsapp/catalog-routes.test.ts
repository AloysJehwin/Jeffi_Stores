import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

// The catalog and quote routes of the WhatsApp page: brochure PDF, links (offers and collections), back-in-stock
// sign-ups, and the stock-aware product search. The libs behind them have their own tests.

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn(), authenticateAnyUser: vi.fn(), authenticateBusiness: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn(), isPlatformOwner: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/support/sessions', () => ({ getSessionRow: vi.fn() }))
vi.mock('@/lib/support/http', async orig => ({ ...(await orig<typeof import('@/lib/support/http')>()), agentRef: async () => ({ adminId: 'admin-1', name: 'Asha', lang: 'en' }) }))
vi.mock('@/lib/whatsapp/brochure', () => ({ MAX_BROCHURE_PRODUCTS: 30, sendBrochureToChat: vi.fn() }))
vi.mock('@/lib/whatsapp/links', () => ({ listChatLinks: vi.fn(), sendLinkToChat: vi.fn() }))
vi.mock('@/lib/whatsapp/stock-alerts', () => ({ MAX_ALERT_ITEMS: 10, registerBackInStock: vi.fn(), pendingBackInStock: vi.fn(), withStock: vi.fn() }))
vi.mock('@/lib/support/inbox/api/ops', () => ({ productSearch: vi.fn() }))

import * as brochure from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/brochure/route'
import * as links from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/links/route'
import * as stockAlerts from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/stock-alerts/route'
import * as products from '@admin/app/api/(admin)/admin/whatsapp/products/route'

import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { getSessionRow } from '@/lib/support/sessions'
import { InboxError } from '@/lib/support/inbox/errors'
import { sendBrochureToChat } from '@/lib/whatsapp/brochure'
import { listChatLinks, sendLinkToChat } from '@/lib/whatsapp/links'
import { registerBackInStock, pendingBackInStock, withStock } from '@/lib/whatsapp/stock-alerts'
import { productSearch } from '@/lib/support/inbox/api/ops'

const SID = '11111111-1111-4111-8111-111111111111'
const PID = '22222222-2222-4222-8222-222222222222'
const PARAMS = { params: Promise.resolve({ sessionId: SID }) }

type Mod = Record<string, any>
// [label, module, export, url, body, scope it needs]
const ROUTES: Array<[string, Mod, 'GET' | 'POST', string, unknown, 'whatsapp:read' | 'whatsapp:write']> = [
  ['brochure', brochure, 'POST', '/brochure', { productIds: [PID], showPrices: true }, 'whatsapp:write'],
  ['links', links, 'GET', '/links', undefined, 'whatsapp:read'],
  ['links', links, 'POST', '/links', { kind: 'offer', id: PID }, 'whatsapp:write'],
  ['stock-alerts', stockAlerts, 'GET', '/stock-alerts', undefined, 'whatsapp:read'],
  ['stock-alerts', stockAlerts, 'POST', '/stock-alerts', { items: [{ productId: PID }] }, 'whatsapp:write'],
]

const req = (method: string, path: string, body?: unknown) =>
  new NextRequest(`http://localhost/api/admin/whatsapp/chats/${SID}${path}`, {
    method,
    ...(body !== undefined ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  })
const admin = (scopes: string[]) => ({ adminId: 'admin-1', email: 'a@x.in', role: 'admin', scopes })
const ALL = ['whatsapp:read', 'whatsapp:write', 'products:read']
const metaChat = (over: Record<string, unknown> = {}) => ({ id: SID, status: 'open', channel: 'whatsapp', wa_provider: 'meta', ...over })

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(authenticateAdmin).mockResolvedValue(admin(ALL) as any)
  vi.mocked(hasScope).mockImplementation(((_r: string, scopes: string[], scope: string) => scopes.includes(scope)) as any)
  vi.mocked(getSessionRow).mockResolvedValue(metaChat() as any)
})

describe.each(ROUTES)('%s %s %s gates', (_l, mod, method, path, body, scope) => {
  const call = () => mod[method](req(method, path, body), PARAMS)
  it('401 without an admin', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null)
    expect((await call()).status).toBe(401)
  })
  it(`403 without ${scope}`, async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(admin(['products:read', 'customers:write']) as any)
    expect((await call()).status).toBe(403)
  })
  it('403 without products:read (the catalog data)', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(admin(['whatsapp:read', 'whatsapp:write']) as any)
    expect((await call()).status).toBe(403)
  })
  it('404 unless the chat is on the store\'s own WhatsApp number', async () => {
    vi.mocked(getSessionRow).mockResolvedValue(metaChat({ wa_provider: 'twilio' }) as any)
    expect((await call()).status).toBe(404)
  })
})

describe('POST brochure', () => {
  const body = { productIds: [PID], showPrices: false, title: 'Tools' }
  it('sends the brochure and returns the message', async () => {
    vi.mocked(sendBrochureToChat).mockResolvedValue({ id: 'm1' } as any)
    const res = await brochure.POST(req('POST', '/brochure', body), PARAMS)
    expect(await res.json()).toEqual({ message: { id: 'm1' } })
    expect(sendBrochureToChat).toHaveBeenCalledWith(expect.objectContaining({ id: SID }), body, expect.objectContaining({ adminId: 'admin-1' }))
  })
  it('window closed is 409 window_closed', async () => {
    vi.mocked(sendBrochureToChat).mockRejectedValue(new InboxError('closed', 409, 'window_closed'))
    const res = await brochure.POST(req('POST', '/brochure', body), PARAMS)
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'closed', code: 'window_closed' })
  })
  it('rejects no products, a non-uuid id and more than 30; an unexpected failure is a generic 500', async () => {
    for (const bad of [{ productIds: [] }, { productIds: ['x'] }, { productIds: Array(31).fill(PID) }]) expect((await brochure.POST(req('POST', '/brochure', bad), PARAMS)).status).toBe(400)
    vi.mocked(sendBrochureToChat).mockRejectedValue(new Error('pdf exploded'))
    const res = await brochure.POST(req('POST', '/brochure', body), PARAMS)
    expect(res.status).toBe(500)
    expect(JSON.stringify(await res.json())).not.toContain('exploded')
  })
})

describe('/links', () => {
  it('GET lists offers and collections with the search text', async () => {
    vi.mocked(listChatLinks).mockResolvedValue([{ kind: 'offer', id: 'o1', title: 'Diwali', subtitle: null }])
    const res = await links.GET(new NextRequest(`http://localhost/api/admin/whatsapp/chats/${SID}/links?q=di`), PARAMS)
    expect((await res.json()).links).toHaveLength(1)
    expect(listChatLinks).toHaveBeenCalledWith('di')
  })
  it('POST sends one; window closed is 409; an unknown one is its 404; a bad body is 400', async () => {
    vi.mocked(sendLinkToChat).mockResolvedValueOnce({ id: 'm1' } as any)
    expect(await (await links.POST(req('POST', '/links', { kind: 'collection', id: PID }), PARAMS)).json()).toEqual({ message: { id: 'm1' } })
    vi.mocked(sendLinkToChat).mockRejectedValueOnce(new InboxError('closed', 409, 'window_closed'))
    expect((await links.POST(req('POST', '/links', { kind: 'offer', id: PID }), PARAMS)).status).toBe(409)
    vi.mocked(sendLinkToChat).mockRejectedValueOnce(new InboxError('gone', 404))
    expect((await links.POST(req('POST', '/links', { kind: 'offer', id: PID }), PARAMS)).status).toBe(404)
    expect((await links.POST(req('POST', '/links', { kind: 'page', id: PID }), PARAMS)).status).toBe(400)
  })
})

describe('/stock-alerts', () => {
  it('GET returns what the chat is waiting for', async () => {
    vi.mocked(pendingBackInStock).mockResolvedValue([{ productId: PID, variantId: null }])
    expect(await (await stockAlerts.GET(req('GET', '/stock-alerts'), PARAMS)).json()).toEqual({ pending: [{ productId: PID, variantId: null }] })
    expect(pendingBackInStock).toHaveBeenCalledWith(SID)
  })
  it('POST registers the items for the chat', async () => {
    vi.mocked(registerBackInStock).mockResolvedValue({ registered: [{ productId: PID, variantId: null }], email: false })
    const res = await stockAlerts.POST(req('POST', '/stock-alerts', { items: [{ productId: PID }] }), PARAMS)
    expect(await res.json()).toEqual({ registered: [{ productId: PID, variantId: null }], email: false })
    expect(registerBackInStock).toHaveBeenCalledWith(expect.objectContaining({ id: SID }), [{ productId: PID }])
  })
  it('an item in stock is its 409; a bad body is 400; nothing is registered', async () => {
    vi.mocked(registerBackInStock).mockRejectedValue(new InboxError('in stock', 409))
    expect((await stockAlerts.POST(req('POST', '/stock-alerts', { items: [{ productId: PID }] }), PARAMS)).status).toBe(409)
    vi.mocked(registerBackInStock).mockClear()
    expect((await stockAlerts.POST(req('POST', '/stock-alerts', { items: [] }), PARAMS)).status).toBe(400)
    expect(registerBackInStock).not.toHaveBeenCalled()
  })
})

describe('GET products (search with stock)', () => {
  it('adds the stock state and variants to Support\'s search results', async () => {
    vi.mocked(productSearch).mockResolvedValue(NextResponse.json({ products: [{ productId: PID }] }) as any)
    vi.mocked(withStock).mockResolvedValue([{ productId: PID, inStock: false, variants: [] }] as any)
    const res = await products.GET(new NextRequest('http://localhost/api/admin/whatsapp/products?q=ha'))
    expect(await res.json()).toEqual({ products: [{ productId: PID, inStock: false, variants: [] }] })
    expect(withStock).toHaveBeenCalledWith([{ productId: PID }])
  })
  it('passes a failed search through untouched', async () => {
    vi.mocked(productSearch).mockResolvedValue(NextResponse.json({ error: 'Search failed' }, { status: 500 }))
    expect((await products.GET(new NextRequest('http://localhost/api/admin/whatsapp/products?q=ha'))).status).toBe(500)
    expect(withStock).not.toHaveBeenCalled()
  })
})
