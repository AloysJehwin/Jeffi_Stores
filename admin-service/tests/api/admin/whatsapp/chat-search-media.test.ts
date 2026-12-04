import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// GET chats/[sessionId]/search and /media: the gate, validation and one happy path each.

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn(), authenticateAnyUser: vi.fn(), authenticateBusiness: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn(), isPlatformOwner: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/support/sessions', () => ({ getSessionRow: vi.fn(), getSessionDto: vi.fn() }))
vi.mock('@/lib/whatsapp/search', () => ({ searchChatMessages: vi.fn() }))
vi.mock('@/lib/whatsapp/media', () => ({ MAX_MEDIA: 60, MEDIA_KINDS: ['media', 'docs', 'links'], listChatMedia: vi.fn() }))

import * as search from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/search/route'
import * as media from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/media/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { getSessionRow } from '@/lib/support/sessions'
import { searchChatMessages } from '@/lib/whatsapp/search'
import { listChatMedia } from '@/lib/whatsapp/media'

const SID = '11111111-1111-4111-8111-111111111111'
const PARAMS = { params: Promise.resolve({ sessionId: SID }) }
const get = (path: string) => new NextRequest(`http://localhost/api/admin/whatsapp/chats/${SID}${path}`)
const admin = (scopes: string[]) => ({ adminId: 'admin-1', email: 'a@jeffi.in', role: 'admin', scopes })
const metaChat = () => ({ id: SID, status: 'open', channel: 'whatsapp', wa_provider: 'meta', user_id: 'u1', contact_phone: '+919810000000' })

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(authenticateAdmin).mockResolvedValue(admin(['whatsapp:read']) as any)
  vi.mocked(hasScope).mockImplementation(((_r: string, scopes: string[], scope: string) => scopes.includes(scope)) as any)
  vi.mocked(getSessionRow).mockResolvedValue(metaChat() as any)
})

describe.each([
  ['search', search, '/search?q=hello'],
  ['media', media, '/media'],
])('%s gate', (_l, mod, path) => {
  it('401 without an admin, 403 without whatsapp:read, 404 off the store number', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null)
    expect((await mod.GET(get(path), PARAMS)).status).toBe(401)
    vi.mocked(authenticateAdmin).mockResolvedValue(admin([]) as any)
    expect((await mod.GET(get(path), PARAMS)).status).toBe(403)
    expect(hasScope).toHaveBeenCalledWith('admin', [], 'whatsapp:read')
    vi.mocked(authenticateAdmin).mockResolvedValue(admin(['whatsapp:read']) as any)
    vi.mocked(getSessionRow).mockResolvedValue({ ...metaChat(), wa_provider: 'twilio' } as any)
    expect((await mod.GET(get(path), PARAMS)).status).toBe(404)
  })
})

describe('GET search', () => {
  it('returns the hits for the trimmed query', async () => {
    vi.mocked(searchChatMessages).mockResolvedValue([{ messageId: 'm1' }] as any)
    const res = await search.GET(get('/search?q=%20hello%20'), PARAMS)
    expect(await res.json()).toEqual({ hits: [{ messageId: 'm1' }] })
    expect(searchChatMessages).toHaveBeenCalledWith(expect.objectContaining({ id: SID }), 'hello')
  })

  it('400 for a query under 2 or over 100 characters', async () => {
    expect((await search.GET(get('/search?q=a'), PARAMS)).status).toBe(400)
    expect((await search.GET(get('/search'), PARAMS)).status).toBe(400)
    expect((await search.GET(get(`/search?q=${'x'.repeat(101)}`), PARAMS)).status).toBe(400)
    expect(searchChatMessages).not.toHaveBeenCalled()
  })

  it('500 when the search fails', async () => {
    vi.mocked(searchChatMessages).mockRejectedValue(new Error('db'))
    expect((await search.GET(get('/search?q=hello'), PARAMS)).status).toBe(500)
  })
})

describe('GET media', () => {
  it('defaults to media, passes the cursor and caps the limit at 60', async () => {
    vi.mocked(listChatMedia).mockResolvedValue({ items: [], nextBefore: null })
    const res = await media.GET(get('/media?kind=docs&before=2026-12-01T00:00:00Z&limit=500'), PARAMS)
    expect(await res.json()).toEqual({ items: [], nextBefore: null })
    expect(listChatMedia).toHaveBeenCalledWith(expect.objectContaining({ id: SID }), { kind: 'docs', before: '2026-12-01T00:00:00Z', limit: 60 })
    await media.GET(get('/media'), PARAMS)
    expect(listChatMedia).toHaveBeenLastCalledWith(expect.anything(), { kind: 'media', before: null, limit: 30 })
  })

  it('400 for an unknown kind or a bad cursor', async () => {
    expect((await media.GET(get('/media?kind=gifs'), PARAMS)).status).toBe(400)
    expect((await media.GET(get('/media?before=yesterday'), PARAMS)).status).toBe(400)
    expect(listChatMedia).not.toHaveBeenCalled()
  })

  it('500 when the listing fails', async () => {
    vi.mocked(listChatMedia).mockRejectedValue(new Error('db'))
    expect((await media.GET(get('/media'), PARAMS)).status).toBe(500)
  })
})
