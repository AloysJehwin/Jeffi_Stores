import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// Every route of the WhatsApp page: the gate (401 / 403 / not a WhatsApp chat) for each export, plus the bodies that
// live in lib/whatsapp/api. The shared Support bodies (ops, dispatch, ai...) have their own tests through Support.

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn(), authenticateAnyUser: vi.fn(), authenticateBusiness: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn(), isPlatformOwner: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn(), withTransaction: vi.fn() }))
vi.mock('@/lib/support/sessions', () => ({ getSessionRow: vi.fn(), getSessionDto: vi.fn() }))
vi.mock('@/lib/catalog/brand', () => ({ currentBrandNameAsync: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ billingTenantId: vi.fn(), resolveTenant: vi.fn() }))
vi.mock('@/lib/messaging/tenant-senders', () => ({ PLATFORM_TENANT_ID: 'platform' }))
vi.mock('@/lib/messaging/meta-connect', () => {
  class WhatsAppConnectError extends Error {
    constructor(message: string, readonly status = 400) {
      super(message)
    }
  }
  return { WhatsAppConnectError, connectWhatsApp: vi.fn(), disconnectWhatsApp: vi.fn(), refreshProfile: vi.fn(), resyncTemplates: vi.fn(), whatsappConnection: vi.fn() }
})
vi.mock('@/lib/support/inbox-settings', () => ({ getInboxSettings: vi.fn(), saveInboxSettings: vi.fn() }))
vi.mock('@/lib/support/events', () => ({ subscribeInbox: vi.fn() }))
vi.mock('@/lib/support/admin', () => ({ agentAttachments: vi.fn(), agentReply: vi.fn() }))
vi.mock('@/lib/support/reactions', () => ({ reactToMessage: vi.fn() }))
vi.mock('@/lib/support/inbox-translate', () => ({ translateInbox: vi.fn(), translateReply: vi.fn() }))
vi.mock('@/lib/support/messages', () => ({ saveTranslations: vi.fn() }))
vi.mock('@/lib/whatsapp/chats', () => ({ WA_FILTERS: ['all', 'unread', 'mine', 'unassigned', 'archived'], listWaChats: vi.fn(), updateWaChat: vi.fn() }))
vi.mock('@/lib/whatsapp/messages', () => ({ listChatMessages: vi.fn(), markChatRead: vi.fn(), messageInChat: vi.fn() }))
vi.mock('@/lib/support/http', async orig => ({ ...(await orig<typeof import('@/lib/support/http')>()), sseStream: vi.fn() }))

// The shared Support bodies: the gate is what is under test, so they answer 200 and nothing more.
const { okBodies } = vi.hoisted(() => ({
  okBodies: async (names: string[]) => {
    const { NextResponse } = await import('next/server')
    return Object.fromEntries(names.map(n => [n, async () => NextResponse.json({ ok: true })]))
  },
}))
vi.mock('@/lib/support/inbox/api/ops', () => okBodies(['chatContext', 'saveChatCustomer', 'chatNotes', 'addChatNote', 'team', 'assignToMember', 'productSearch']))
vi.mock('@/lib/support/inbox/api/dispatch', () => okBodies(['templateList', 'sendChatTemplate', 'startChat', 'sendInChat', 'sendRecordDocument', 'convertQuotation']))
vi.mock('@/lib/support/inbox/api/ai', () => okBodies(['chatInsights', 'analyzeChatMessage', 'summarizeChat']))
vi.mock('@/lib/support/inbox/api/ai-cards', () => okBodies(['draftChatQuotation', 'confirmChatPayment', 'actOnInsight']))
vi.mock('@/lib/support/inbox/api/upload', () => okBodies(['uploadChatAttachment']))
vi.mock('@/lib/whatsapp/profile-api', () => okBodies(['getProfile', 'patchProfile', 'putProfilePhoto', 'postDisplayName', 'getCommerce', 'postCatalog', 'deleteCatalog', 'patchCommerceSettings']))

import * as root from '@admin/app/api/(admin)/admin/whatsapp/route'
import * as connect from '@admin/app/api/(admin)/admin/whatsapp/connect/route'
import * as settings from '@admin/app/api/(admin)/admin/whatsapp/settings/route'
import * as templates from '@admin/app/api/(admin)/admin/whatsapp/templates/route'
import * as profile from '@admin/app/api/(admin)/admin/whatsapp/profile/route'
import * as profileName from '@admin/app/api/(admin)/admin/whatsapp/profile/name/route'
import * as profilePhoto from '@admin/app/api/(admin)/admin/whatsapp/profile/photo/route'
import * as commerce from '@admin/app/api/(admin)/admin/whatsapp/commerce/route'
import * as agents from '@admin/app/api/(admin)/admin/whatsapp/agents/route'
import * as products from '@admin/app/api/(admin)/admin/whatsapp/products/route'
import * as newChat from '@admin/app/api/(admin)/admin/whatsapp/new-chat/route'
import * as sendDocument from '@admin/app/api/(admin)/admin/whatsapp/send-document/route'
import * as stream from '@admin/app/api/(admin)/admin/whatsapp/stream/route'
import * as chats from '@admin/app/api/(admin)/admin/whatsapp/chats/route'
import * as chat from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/route'
import * as messages from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/messages/route'
import * as reaction from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/messages/[messageId]/reaction/route'
import * as translate from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/messages/[messageId]/translate/route'
import * as translateBatch from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/translate/route'
import * as translateReplyRoute from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/translate-reply/route'
import * as attachments from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/attachments/route'
import * as read from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/read/route'
import * as context from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/context/route'
import * as customer from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/customer/route'
import * as notes from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/notes/route'
import * as assign from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/assign/route'
import * as template from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/template/route'
import * as send from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/send/route'
import * as convert from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/quotations/[quotationId]/convert/route'
import * as ai from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/ai/route'
import * as aiAnalyze from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/ai/analyze/route'
import * as aiSummary from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/ai/summary/route'
import * as aiQuote from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/ai/quote/route'
import * as aiPayment from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/ai/payment/route'
import * as aiInsight from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/ai/insights/[insightId]/route'

import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope, isPlatformOwner } from '@/lib/auth/scopes'
import { queryMany, queryOne } from '@/lib/shared/db'
import { getSessionRow, getSessionDto } from '@/lib/support/sessions'
import { currentBrandNameAsync } from '@/lib/catalog/brand'
import { billingTenantId, resolveTenant } from '@/lib/tenancy/tenant-context'
import { connectWhatsApp, whatsappConnection, resyncTemplates, refreshProfile } from '@/lib/messaging/meta-connect'
import { getInboxSettings, saveInboxSettings } from '@/lib/support/inbox-settings'
import { subscribeInbox } from '@/lib/support/events'
import { agentAttachments, agentReply } from '@/lib/support/admin'
import { reactToMessage } from '@/lib/support/reactions'
import { listWaChats, updateWaChat } from '@/lib/whatsapp/chats'
import { listChatMessages, markChatRead, messageInChat } from '@/lib/whatsapp/messages'
import { sseStream } from '@/lib/support/http'
import { translateInbox, translateReply } from '@/lib/support/inbox-translate'
import { saveTranslations } from '@/lib/support/messages'

const SID = '11111111-1111-4111-8111-111111111111'
const MID = '22222222-2222-4222-8222-222222222222'
const PARAMS = { params: Promise.resolve({ sessionId: SID, messageId: MID, quotationId: 'q1', insightId: 'i1' }) }

type Mod = Record<string, any>
// [label, module, export, url, scope it needs]
const ROUTES: Array<[string, Mod, 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', string, 'whatsapp:read' | 'whatsapp:write']> = [
  ['bootstrap', root, 'GET', '', 'whatsapp:read'],
  ['connect', connect, 'POST', '/connect', 'whatsapp:write'],
  ['connect', connect, 'DELETE', '/connect', 'whatsapp:write'],
  ['settings', settings, 'PUT', '/settings', 'whatsapp:write'],
  ['templates', templates, 'GET', '/templates', 'whatsapp:read'],
  ['templates', templates, 'POST', '/templates', 'whatsapp:write'],
  ['profile', profile, 'POST', '/profile', 'whatsapp:write'],
  ['profile', profile, 'GET', '/profile', 'whatsapp:read'],
  ['profile', profile, 'PATCH', '/profile', 'whatsapp:write'],
  ['profile name', profileName, 'POST', '/profile/name', 'whatsapp:write'],
  ['profile photo', profilePhoto, 'POST', '/profile/photo', 'whatsapp:write'],
  ['commerce', commerce, 'GET', '/commerce', 'whatsapp:read'],
  ['commerce', commerce, 'POST', '/commerce', 'whatsapp:write'],
  ['commerce', commerce, 'DELETE', '/commerce', 'whatsapp:write'],
  ['commerce', commerce, 'PATCH', '/commerce', 'whatsapp:write'],
  ['agents', agents, 'GET', '/agents', 'whatsapp:read'],
  ['products', products, 'GET', '/products?q=a', 'whatsapp:read'],
  ['new-chat', newChat, 'POST', '/new-chat', 'whatsapp:write'],
  ['send-document', sendDocument, 'POST', '/send-document', 'whatsapp:write'],
  ['stream', stream, 'GET', '/stream', 'whatsapp:read'],
  ['chats', chats, 'GET', '/chats', 'whatsapp:read'],
  ['chat', chat, 'GET', `/chats/${SID}`, 'whatsapp:read'],
  ['chat', chat, 'PATCH', `/chats/${SID}`, 'whatsapp:write'],
  ['messages', messages, 'GET', `/chats/${SID}/messages`, 'whatsapp:read'],
  ['messages', messages, 'POST', `/chats/${SID}/messages`, 'whatsapp:write'],
  ['reaction', reaction, 'POST', `/chats/${SID}/messages/${MID}/reaction`, 'whatsapp:write'],
  ['translate', translate, 'POST', `/chats/${SID}/messages/${MID}/translate`, 'whatsapp:read'],
  ['translate batch', translateBatch, 'POST', `/chats/${SID}/translate`, 'whatsapp:read'],
  ['translate reply', translateReplyRoute, 'POST', `/chats/${SID}/translate-reply`, 'whatsapp:read'],
  ['attachments', attachments, 'POST', `/chats/${SID}/attachments`, 'whatsapp:write'],
  ['read', read, 'POST', `/chats/${SID}/read`, 'whatsapp:write'],
  ['context', context, 'GET', `/chats/${SID}/context`, 'whatsapp:read'],
  ['customer', customer, 'POST', `/chats/${SID}/customer`, 'whatsapp:write'],
  ['notes', notes, 'GET', `/chats/${SID}/notes`, 'whatsapp:read'],
  ['notes', notes, 'POST', `/chats/${SID}/notes`, 'whatsapp:write'],
  ['assign', assign, 'POST', `/chats/${SID}/assign`, 'whatsapp:write'],
  ['template', template, 'POST', `/chats/${SID}/template`, 'whatsapp:write'],
  ['send', send, 'POST', `/chats/${SID}/send`, 'whatsapp:write'],
  ['convert', convert, 'POST', `/chats/${SID}/quotations/q1/convert`, 'whatsapp:write'],
  ['ai', ai, 'GET', `/chats/${SID}/ai`, 'whatsapp:read'],
  ['ai analyze', aiAnalyze, 'POST', `/chats/${SID}/ai/analyze`, 'whatsapp:write'],
  ['ai summary', aiSummary, 'POST', `/chats/${SID}/ai/summary`, 'whatsapp:write'],
  ['ai quote', aiQuote, 'POST', `/chats/${SID}/ai/quote`, 'whatsapp:write'],
  ['ai payment', aiPayment, 'POST', `/chats/${SID}/ai/payment`, 'whatsapp:write'],
  ['ai insight', aiInsight, 'POST', `/chats/${SID}/ai/insights/i1`, 'whatsapp:write'],
]

const req = (method: string, path: string, body?: unknown) =>
  new NextRequest(`http://localhost/api/admin/whatsapp${path}`, {
    method,
    ...(body !== undefined ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  })

const admin = (scopes: string[]) => ({ adminId: 'admin-1', email: 'owner@jeffi.in', role: 'admin', scopes })
const WRITER = ['whatsapp:read', 'whatsapp:write']
// The owner's credentials:write rides along for the owner-only routes.
const ALL = [...WRITER, 'credentials:write']
const metaChat = (over: Record<string, unknown> = {}) => ({ id: SID, status: 'open', channel: 'whatsapp', wa_provider: 'meta', ticket_number: 'SUP-1', wa_audience: 'customer', ...over })

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(authenticateAdmin).mockResolvedValue(admin(ALL) as any)
  vi.mocked(hasScope).mockImplementation(((_r: string, scopes: string[], scope: string) => scopes.includes(scope)) as any)
  vi.mocked(isPlatformOwner).mockReturnValue(true)
  vi.mocked(getSessionRow).mockResolvedValue(metaChat() as any)
  vi.mocked(billingTenantId).mockResolvedValue('t1')
  vi.mocked(queryOne).mockImplementation((async (sql: string) => (sql.includes('concat_ws') ? { name: 'Priya Agent', support_language: 'en' } : { support_language: 'en' })) as any)
})

describe('every WhatsApp route is gated', () => {
  it('covers every route file', () => {
    expect(ROUTES.length).toBe(45)
  })

  describe.each(ROUTES)('%s %s %s', (_label, mod, method, path, scope) => {
    it('401 without an admin', async () => {
      vi.mocked(authenticateAdmin).mockResolvedValue(null)
      const res = await mod[method](req(method, path, method === 'GET' ? undefined : {}), PARAMS)
      expect(res.status).toBe(401)
    })

    it(`403 without ${scope}`, async () => {
      // A Support scope is not enough, and read does not reach a write route.
      vi.mocked(authenticateAdmin).mockResolvedValue(admin(scope === 'whatsapp:write' ? ['whatsapp:read', 'customers:write'] : ['customers:read', 'customers:write']) as any)
      const res = await mod[method](req(method, path, method === 'GET' ? undefined : {}), PARAMS)
      expect(res.status).toBe(403)
      expect(vi.mocked(hasScope)).toHaveBeenCalledWith('admin', expect.any(Array), scope)
    })
  })

  it('a chat route answers 404 unless the chat is on the store\'s own WhatsApp number', async () => {
    for (const row of [metaChat({ channel: 'web' }), metaChat({ wa_provider: 'twilio' }), metaChat({ wa_provider: null }), null]) {
      vi.mocked(getSessionRow).mockResolvedValue(row as any)
      expect((await chat.GET(req('GET', `/chats/${SID}`), PARAMS)).status).toBe(404)
      expect((await notes.POST(req('POST', `/chats/${SID}/notes`, {}), PARAMS)).status).toBe(404)
    }
  })

  it('the owner-only routes refuse a member who has whatsapp:write but not credentials:write', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(admin(WRITER) as any)
    for (const [mod, method, path] of [[connect, 'POST', '/connect'], [connect, 'DELETE', '/connect'], [settings, 'PUT', '/settings'], [templates, 'POST', '/templates'], [profile, 'PATCH', '/profile'], [profileName, 'POST', '/profile/name'], [profilePhoto, 'POST', '/profile/photo'], [commerce, 'POST', '/commerce'], [commerce, 'DELETE', '/commerce'], [commerce, 'PATCH', '/commerce']] as const) {
      const res = await (mod as Mod)[method](req(method, path, {}), PARAMS)
      expect(res.status).toBe(403)
      expect(await res.json()).toEqual({ error: 'Only the store owner can change WhatsApp' })
    }
    expect(connectWhatsApp).not.toHaveBeenCalled()
    expect(saveInboxSettings).not.toHaveBeenCalled()
  })
})

it('the owner reaches the profile and catalog writes', async () => {
  for (const [mod, method, path] of [[profile, 'PATCH', '/profile'], [profileName, 'POST', '/profile/name'], [profilePhoto, 'POST', '/profile/photo'], [commerce, 'POST', '/commerce'], [commerce, 'DELETE', '/commerce'], [commerce, 'PATCH', '/commerce']] as const) {
    expect((await (mod as Mod)[method](req(method, path, {}), PARAMS)).status).toBe(200)
  }
})

describe('GET /api/admin/whatsapp', () => {
  it('returns the connection, the AI settings and who is asking', async () => {
    vi.mocked(whatsappConnection).mockResolvedValue({ connected: null } as any)
    vi.mocked(getInboxSettings).mockResolvedValue({ aiEnabled: true } as any)
    const res = await root.GET(req('GET', ''))
    expect(await res.json()).toEqual({ connection: { connected: null }, settings: { aiEnabled: true }, me: { adminId: 'admin-1', canWrite: true, isOwner: true } })
    expect(whatsappConnection).toHaveBeenCalledWith('t1', { role: 'admin', scopes: ALL })
  })

  it('a read-only member is not a writer', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(admin(['whatsapp:read']) as any)
    vi.mocked(isPlatformOwner).mockReturnValue(false)
    vi.mocked(whatsappConnection).mockResolvedValue({} as any)
    vi.mocked(getInboxSettings).mockResolvedValue({} as any)
    const body = await (await root.GET(req('GET', ''))).json()
    expect(body.me).toEqual({ adminId: 'admin-1', canWrite: false, isOwner: false })
  })
})

describe('owner-only writes', () => {
  it('PUT settings saves the validated settings (with the AI switch and the timer)', async () => {
    const next = { aiEnabled: false, autoReply: true, autoReplyAfterMinutes: 15, threshold: 0.9, hours: null, followUpHours: 24 }
    vi.mocked(saveInboxSettings).mockResolvedValue(next as any)
    const res = await settings.PUT(req('PUT', '/settings', next))
    expect(await res.json()).toEqual({ settings: next })
    expect(saveInboxSettings).toHaveBeenCalledWith(next)
  })

  it('PUT settings rejects a timer outside 1 to 1440 minutes and a missing AI switch', async () => {
    const ok = { aiEnabled: true, autoReply: false, autoReplyAfterMinutes: 10, threshold: 0.85, hours: null, followUpHours: 48 }
    expect((await settings.PUT(req('PUT', '/settings', { ...ok, autoReplyAfterMinutes: 0 }))).status).toBe(400)
    expect((await settings.PUT(req('PUT', '/settings', { ...ok, autoReplyAfterMinutes: 1441 }))).status).toBe(400)
    const { aiEnabled: _drop, ...noSwitch } = ok
    expect((await settings.PUT(req('PUT', '/settings', noSwitch))).status).toBe(400)
    expect(saveInboxSettings).not.toHaveBeenCalled()
  })

  it('PUT settings accepts greeting and away, and refuses them enabled without text or out of range', async () => {
    const ok = { aiEnabled: true, autoReply: false, autoReplyAfterMinutes: 10, threshold: 0.85, hours: null, followUpHours: 48 }
    const withTexts = { ...ok, greeting: { enabled: true, text: 'Welcome back', idleDays: 14 }, away: { enabled: false, text: '', cooldownHours: 12 } }
    vi.mocked(saveInboxSettings).mockResolvedValue(withTexts as any)
    expect((await settings.PUT(req('PUT', '/settings', withTexts))).status).toBe(200)
    expect(saveInboxSettings).toHaveBeenCalledWith(withTexts)
    vi.mocked(saveInboxSettings).mockClear()
    for (const bad of [
      { greeting: { enabled: true, text: '  ', idleDays: 14 } },
      { away: { enabled: true, text: '', cooldownHours: 12 } },
      { greeting: { enabled: false, text: '', idleDays: 0 } },
      { greeting: { enabled: false, text: '', idleDays: 366 } },
      { away: { enabled: false, text: '', cooldownHours: 169 } },
      { away: { enabled: false, text: 'x'.repeat(1001), cooldownHours: 12 } },
    ]) {
      expect((await settings.PUT(req('PUT', '/settings', { ...ok, ...bad }))).status).toBe(400)
    }
    expect(saveInboxSettings).not.toHaveBeenCalled()
  })

  it('POST templates needs a connected number, then resubmits', async () => {
    vi.mocked(whatsappConnection).mockResolvedValueOnce({ connected: null } as any)
    expect((await templates.POST(req('POST', '/templates', {}))).status).toBe(409)
    vi.mocked(whatsappConnection).mockResolvedValue({ connected: { number: '+91' } } as any)
    expect((await templates.POST(req('POST', '/templates', {}))).status).toBe(200)
    expect(resyncTemplates).toHaveBeenCalledWith('t1')
  })

  it('POST profile refreshes from Meta for any writer, owner or not', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(admin(WRITER) as any)
    vi.mocked(whatsappConnection).mockResolvedValue({ connected: {} } as any)
    const res = await profile.POST(req('POST', '/profile', {}))
    expect(await res.json()).toEqual({ connection: { connected: {} } })
    expect(refreshProfile).toHaveBeenCalledWith('t1')
  })
})

describe('chats', () => {
  it('GET lists with the filter, label, search and cursor', async () => {
    const list = { chats: [], counts: { all: 0, unread: 0, mine: 0, unassigned: 0, archived: 0 }, labels: [], nextCursor: null }
    vi.mocked(listWaChats).mockResolvedValue(list as any)
    const res = await chats.GET(req('GET', '/chats?filter=mine&label=vip&q=ravi&cursor=abc'))
    expect(await res.json()).toEqual(list)
    expect(listWaChats).toHaveBeenCalledWith({ filter: 'mine', label: 'vip', q: 'ravi', cursor: 'abc', adminId: 'admin-1', limit: undefined })
  })

  it('GET falls back to all for an unknown filter', async () => {
    vi.mocked(listWaChats).mockResolvedValue({} as any)
    await chats.GET(req('GET', '/chats?filter=everything'))
    expect(vi.mocked(listWaChats).mock.calls[0][0].filter).toBe('all')
  })

  it('PATCH pins the chat', async () => {
    vi.mocked(updateWaChat).mockResolvedValue({ id: SID, pinnedAt: 'now' } as any)
    const res = await chat.PATCH(req('PATCH', `/chats/${SID}`, { pinned: true }), PARAMS)
    expect(await res.json()).toEqual({ chat: { id: SID, pinnedAt: 'now' } })
    expect(updateWaChat).toHaveBeenCalledWith(SID, { pinned: true })
  })

  it('PATCH marks the chat unread or clears the mark', async () => {
    vi.mocked(updateWaChat).mockResolvedValue({ id: SID, markedUnread: true } as any)
    await chat.PATCH(req('PATCH', `/chats/${SID}`, { unread: true }), PARAMS)
    expect(updateWaChat).toHaveBeenCalledWith(SID, { unread: true })
    await chat.PATCH(req('PATCH', `/chats/${SID}`, { unread: false }), PARAMS)
    expect(updateWaChat).toHaveBeenLastCalledWith(SID, { unread: false })
  })

  it('PATCH refuses an empty change, a long label and an unknown status', async () => {
    for (const body of [{}, { labels: ['x'.repeat(25)] }, { labels: Array.from({ length: 11 }, (_, i) => `l${i}`) }, { status: 'deleted' }]) {
      expect((await chat.PATCH(req('PATCH', `/chats/${SID}`, body), PARAMS)).status).toBe(400)
    }
    expect(updateWaChat).not.toHaveBeenCalled()
  })

  it('GET returns the chat', async () => {
    vi.mocked(getSessionDto).mockResolvedValue({ id: SID } as any)
    expect(await (await chat.GET(req('GET', `/chats/${SID}`), PARAMS)).json()).toEqual({ chat: { id: SID } })
  })
})

describe('messages', () => {
  it('GET pages in the agent language', async () => {
    vi.mocked(currentBrandNameAsync).mockResolvedValue('Jeffi')
    vi.mocked(listChatMessages).mockResolvedValue({ messages: [], hasMore: true, nextCursor: MID })
    const res = await messages.GET(req('GET', `/chats/${SID}/messages?before=${MID}&limit=20`), PARAMS)
    expect(await res.json()).toEqual({ messages: [], hasMore: true, nextCursor: MID, lang: 'en', autoTranslate: true })
    expect(listChatMessages).toHaveBeenCalledWith(SID, { before: MID, limit: 20, lang: 'en', brand: 'Jeffi' })
  })

  it('GET refuses a cursor that is not a message id', async () => {
    expect((await messages.GET(req('GET', `/chats/${SID}/messages?before=nope`), PARAMS)).status).toBe(400)
    expect(listChatMessages).not.toHaveBeenCalled()
  })

  it('POST replies as the agent, quoting a message of this chat', async () => {
    vi.mocked(messageInChat).mockResolvedValue(true)
    vi.mocked(agentAttachments).mockResolvedValue([])
    vi.mocked(agentReply).mockResolvedValue({ id: 'm-new' } as any)
    const res = await messages.POST(req('POST', `/chats/${SID}/messages`, { text: '  On it ', replyToId: MID, clientId: 'c-1' }), PARAMS)
    expect(await res.json()).toEqual({ message: { id: 'm-new' } })
    expect(messageInChat).toHaveBeenCalledWith(SID, MID)
    expect(agentReply).toHaveBeenCalledWith(expect.objectContaining({ id: SID }), { adminId: 'admin-1', name: 'Priya Agent', lang: 'en' }, { text: 'On it', clientId: 'c-1', attachments: [], replyToId: MID, customerText: null, autoTranslate: false })
  })

  it('POST refuses to quote a message from another chat', async () => {
    vi.mocked(messageInChat).mockResolvedValue(false)
    const res = await messages.POST(req('POST', `/chats/${SID}/messages`, { text: 'hi', replyToId: MID }), PARAMS)
    expect(res.status).toBe(400)
    expect(agentReply).not.toHaveBeenCalled()
  })

  it('POST takes drive files and refuses ones the agent cannot use', async () => {
    const F = '33333333-3333-4333-8333-333333333333'
    vi.mocked(agentAttachments).mockResolvedValueOnce(null)
    expect((await messages.POST(req('POST', `/chats/${SID}/messages`, { attachments: [F] }), PARAMS)).status).toBe(400)
    vi.mocked(agentAttachments).mockResolvedValueOnce([{ driveFileId: F } as any])
    vi.mocked(agentReply).mockResolvedValue({ id: 'm2' } as any)
    expect((await messages.POST(req('POST', `/chats/${SID}/messages`, { attachments: [F] }), PARAMS)).status).toBe(200)
    expect(agentAttachments).toHaveBeenLastCalledWith({ adminId: 'admin-1', role: 'admin', scopes: ALL }, [F])
  })

  it('POST needs text or a file', async () => {
    expect((await messages.POST(req('POST', `/chats/${SID}/messages`, { text: '  ' }), PARAMS)).status).toBe(400)
    expect(agentReply).not.toHaveBeenCalled()
  })

  it('POST to a closed chat reopens it, then sends on the reloaded chat', async () => {
    vi.mocked(getSessionRow).mockResolvedValueOnce(metaChat({ status: 'closed' }) as any).mockResolvedValue(metaChat() as any)
    vi.mocked(agentAttachments).mockResolvedValue([])
    vi.mocked(agentReply).mockResolvedValue({ id: 'm9' } as any)
    const res = await messages.POST(req('POST', `/chats/${SID}/messages`, { text: 'hi' }), PARAMS)
    expect(res.status).toBe(200)
    expect(updateWaChat).toHaveBeenCalledWith(SID, { status: 'open' })
    expect(vi.mocked(agentReply).mock.calls[0][0]).toMatchObject({ status: 'open' })
  })
})

const outcome = (over: Record<string, unknown> = {}) => ({ translations: {}, skipped: [], failed: [], walletEmpty: false, ...over })

describe('translate', () => {
  const url = `/chats/${SID}/messages/${MID}/translate`
  const row = (over: Record<string, unknown> = {}) => vi.mocked(queryOne).mockResolvedValue({ message: 'Vanakkam', lang: 'ta', translations: {}, ...over } as any)

  it('translates on demand and caches it', async () => {
    row()
    vi.mocked(translateInbox).mockResolvedValue(outcome({ translations: { [MID]: 'Hello' } }))
    const res = await translate.POST(req('POST', url, { lang: 'en' }), PARAMS)
    expect(await res.json()).toEqual({ translation: { text: 'Hello', lang: 'en' }, from: 'ta' })
    expect(translateInbox).toHaveBeenCalledWith([{ id: MID, text: 'Vanakkam' }], 'en')
    expect(saveTranslations).toHaveBeenCalledWith(MID, SID, { en: 'Hello' })
  })

  it('answers from the cache without the engines', async () => {
    row({ translations: { en: 'Hello' } })
    const res = await translate.POST(req('POST', url, { lang: 'en' }), PARAMS)
    expect(await res.json()).toEqual({ translation: { text: 'Hello', lang: 'en' }, from: 'ta' })
    expect(translateInbox).not.toHaveBeenCalled()
  })

  it('works for a read-only member', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(admin(['whatsapp:read']) as any)
    row({ translations: { en: 'Hello' } })
    expect((await translate.POST(req('POST', url, { lang: 'en' }), PARAMS)).status).toBe(200)
  })

  it('404 for a message of another chat, 400 for a bad language or text the reader already reads', async () => {
    vi.mocked(queryOne).mockResolvedValue(null as any)
    expect((await translate.POST(req('POST', url, { lang: 'en' }), PARAMS)).status).toBe(404)
    row()
    expect((await translate.POST(req('POST', url, { lang: 'xx' }), PARAMS)).status).toBe(400)
    row({ message: 'Hello there', lang: 'en' })
    vi.mocked(translateInbox).mockResolvedValue(outcome({ skipped: [MID] }))
    expect((await translate.POST(req('POST', url, { lang: 'en' }), PARAMS)).status).toBe(400)
    expect(saveTranslations).not.toHaveBeenCalled()
  })

  it('502 when the engines fail and 402 when the AI wallet is empty, and nothing is cached', async () => {
    row()
    vi.mocked(translateInbox).mockResolvedValue(outcome({ failed: [MID] }))
    expect((await translate.POST(req('POST', url, { lang: 'en' }), PARAMS)).status).toBe(502)
    vi.mocked(translateInbox).mockResolvedValue(outcome({ failed: [MID], walletEmpty: true }))
    const res = await translate.POST(req('POST', url, { lang: 'en' }), PARAMS)
    expect(res.status).toBe(402)
    expect((await res.json()).walletEmpty).toBe(true)
    expect(saveTranslations).not.toHaveBeenCalled()
  })
})

describe('translate batch', () => {
  const url = `/chats/${SID}/translate`
  const ID2 = '33333333-3333-4333-8333-333333333333'

  it('returns cached translations, translates the rest in one call and caches them', async () => {
    vi.mocked(queryMany).mockResolvedValue([
      { id: MID, message: 'Vanakkam', translations: { en: 'Hello' } },
      { id: ID2, message: 'Eppo varum', translations: {} },
    ] as any)
    vi.mocked(translateInbox).mockResolvedValue(outcome({ translations: { [ID2]: 'When will it come' } }))
    const res = await translateBatch.POST(req('POST', url, { lang: 'en', ids: [MID, ID2] }), PARAMS)
    expect(await res.json()).toEqual({ translations: { [MID]: 'Hello', [ID2]: 'When will it come' }, skipped: [], walletEmpty: false })
    expect(translateInbox).toHaveBeenCalledWith([{ id: ID2, text: 'Eppo varum' }], 'en')
    expect(saveTranslations).toHaveBeenCalledTimes(1)
    expect(saveTranslations).toHaveBeenCalledWith(ID2, SID, { en: 'When will it come' })
  })

  it('passes the wallet state on and 400s a bad body', async () => {
    vi.mocked(queryMany).mockResolvedValue([{ id: ID2, message: 'Eppo varum', translations: {} }] as any)
    vi.mocked(translateInbox).mockResolvedValue(outcome({ failed: [ID2], walletEmpty: true }))
    expect((await (await translateBatch.POST(req('POST', url, { lang: 'en', ids: [ID2] }), PARAMS)).json()).walletEmpty).toBe(true)
    for (const body of [{ lang: 'xx', ids: [ID2] }, { lang: 'en', ids: [] }, { lang: 'en', ids: ['nope'] }]) {
      expect((await translateBatch.POST(req('POST', url, body), PARAMS)).status).toBe(400)
    }
  })
})

describe('translate reply', () => {
  const url = `/chats/${SID}/translate-reply`

  it("writes the reply in the language of the customer's recent messages", async () => {
    vi.mocked(queryMany).mockResolvedValue([{ message: 'எப்போது வரும்' }, { message: 'ஆர்டர் எங்கே' }] as any)
    vi.mocked(translateReply).mockResolvedValue({ text: 'நாளை வரும்', same: false, walletEmpty: false })
    const res = await translateReplyRoute.POST(req('POST', url, { text: 'It arrives tomorrow' }), PARAMS)
    expect(await res.json()).toEqual({ lang: 'ta', same: false, text: 'நாளை வரும்' })
    expect(translateReply).toHaveBeenCalledWith('It arrives tomorrow', 'ta')
  })

  it('says same when the customer writes the language the reply is in', async () => {
    vi.mocked(queryMany).mockResolvedValue([{ message: 'When will it arrive' }] as any)
    vi.mocked(translateReply).mockResolvedValue({ text: null, same: true, walletEmpty: false })
    expect(await (await translateReplyRoute.POST(req('POST', url, { text: 'Tomorrow' }), PARAMS)).json()).toEqual({ lang: 'en', same: true, text: 'Tomorrow' })
  })

  it('502 on failure, 402 on an empty wallet, 400 on empty text', async () => {
    vi.mocked(queryMany).mockResolvedValue([{ message: 'எப்போது வரும்' }] as any)
    vi.mocked(translateReply).mockResolvedValue({ text: null, same: false, walletEmpty: false })
    expect((await translateReplyRoute.POST(req('POST', url, { text: 'Tomorrow' }), PARAMS)).status).toBe(502)
    vi.mocked(translateReply).mockResolvedValue({ text: null, same: false, walletEmpty: true })
    expect((await translateReplyRoute.POST(req('POST', url, { text: 'Tomorrow' }), PARAMS)).status).toBe(402)
    expect((await translateReplyRoute.POST(req('POST', url, { text: '  ' }), PARAMS)).status).toBe(400)
  })
})

describe('reaction and read', () => {
  it('POST reacts as the agent and returns the message', async () => {
    vi.mocked(messageInChat).mockResolvedValue(true)
    vi.mocked(reactToMessage).mockResolvedValue({ id: MID, reactions: { business: '👍' } } as any)
    const res = await reaction.POST(req('POST', `/chats/${SID}/messages/${MID}/reaction`, { emoji: '👍' }), PARAMS)
    expect(await res.json()).toEqual({ message: { id: MID, reactions: { business: '👍' } } })
    expect(reactToMessage).toHaveBeenCalledWith(SID, MID, '👍', { adminId: 'admin-1', name: 'Priya Agent' })
  })

  it("'' removes it; more than 8 characters is refused; a message of another chat is a 404", async () => {
    vi.mocked(messageInChat).mockResolvedValue(true)
    vi.mocked(reactToMessage).mockResolvedValue({ id: MID } as any)
    expect((await reaction.POST(req('POST', `/chats/${SID}/messages/${MID}/reaction`, { emoji: '' }), PARAMS)).status).toBe(200)
    expect((await reaction.POST(req('POST', `/chats/${SID}/messages/${MID}/reaction`, { emoji: '123456789' }), PARAMS)).status).toBe(400)
    vi.mocked(messageInChat).mockResolvedValue(false)
    expect((await reaction.POST(req('POST', `/chats/${SID}/messages/${MID}/reaction`, { emoji: '👍' }), PARAMS)).status).toBe(404)
  })

  it('read marks the chat read', async () => {
    const res = await read.POST(req('POST', `/chats/${SID}/read`, {}), PARAMS)
    expect(await res.json()).toEqual({ ok: true })
    expect(markChatRead).toHaveBeenCalledWith(expect.objectContaining({ id: SID }))
  })
})

describe('GET stream', () => {
  const sent: unknown[] = []
  let onEvent: (e: any) => void = () => {}

  beforeEach(() => {
    sent.length = 0
    vi.mocked(resolveTenant).mockResolvedValue({ tenantId: 't1' } as any)
    vi.mocked(subscribeInbox).mockImplementation(((_t: any, fn: any) => {
      onEvent = fn
      return () => {}
    }) as any)
    vi.mocked(sseStream).mockImplementation((async (_r: any, fn: any) => {
      await fn((e: unknown) => sent.push(e))
      return new Response('stream')
    }) as any)
  })

  it("forwards only events of the store's own WhatsApp chats", async () => {
    vi.mocked(queryOne).mockImplementation((async (_sql: string, p: string[]) => (p[0] === 'wa-1' ? { channel: 'whatsapp', wa_provider: 'meta' } : { channel: 'web', wa_provider: null })) as any)
    expect((await stream.GET(req('GET', '/stream'))).status).toBe(200)
    expect(sent).toEqual([{ kind: 'hello' }])
    expect(subscribeInbox).toHaveBeenCalledWith('t1', expect.any(Function))
    onEvent({ kind: 'message', sessionId: 'wa-1' })
    onEvent({ kind: 'message', sessionId: 'web-1' })
    onEvent({ kind: 'session', sessionId: 'wa-2', session: { id: 'wa-2', channel: 'whatsapp', waProvider: 'meta' } })
    onEvent({ kind: 'session', sessionId: 'tw-1', session: { id: 'tw-1', channel: 'whatsapp', waProvider: 'twilio' } })
    onEvent({ kind: 'message', sessionId: 'wa-1' })
    await vi.waitFor(() => expect(sent).toHaveLength(4))
    expect(sent.slice(1)).toEqual([{ kind: 'message', sessionId: 'wa-1' }, { kind: 'session', sessionId: 'wa-2', session: { id: 'wa-2', channel: 'whatsapp', waProvider: 'meta' } }, { kind: 'message', sessionId: 'wa-1' }])
  })
})
