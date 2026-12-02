import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// The WhatsApp page's timer, reminder, products, AI-quotation-draft and quotation routes: the gate, validation and one happy path each.

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn(), authenticateAnyUser: vi.fn(), authenticateBusiness: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn(), isPlatformOwner: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/support/sessions', () => ({ getSessionRow: vi.fn(), getSessionDto: vi.fn() }))
vi.mock('@/lib/whatsapp/timers', () => {
  class TimerError extends Error {
    constructor(message: string, readonly status = 400) {
      super(message)
    }
  }
  return { TimerError, setAiTimer: vi.fn() }
})
vi.mock('@/lib/whatsapp/reminders', () => {
  class ReminderError extends Error {
    constructor(message: string, readonly status = 400) {
      super(message)
    }
  }
  return { ReminderError, setReminder: vi.fn() }
})
vi.mock('@/lib/whatsapp/products', () => ({ MAX_PRODUCTS: 10, sendProductsToChat: vi.fn() }))
vi.mock('@/lib/whatsapp/quote-from-chat', () => ({ MAX_DRAFT_MESSAGES: 20, draftQuoteFromMessages: vi.fn(), createQuotationFromChat: vi.fn() }))
vi.mock('@/lib/support/wa-ai/quote-draft', () => ({
  QuoteDraftError: class QuoteDraftError extends Error {
    constructor(message: string, readonly status = 400) {
      super(message)
    }
  },
}))

import * as aiTimer from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/ai-timer/route'
import * as reminder from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/reminder/route'
import * as products from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/products/route'
import * as quoteDraft from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/ai/quote-draft/route'
import * as quotations from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/quotations/route'

import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne } from '@/lib/shared/db'
import { getSessionRow, getSessionDto } from '@/lib/support/sessions'
import { setAiTimer, TimerError } from '@/lib/whatsapp/timers'
import { setReminder, ReminderError } from '@/lib/whatsapp/reminders'
import { sendProductsToChat } from '@/lib/whatsapp/products'
import { draftQuoteFromMessages, createQuotationFromChat } from '@/lib/whatsapp/quote-from-chat'
import { QuoteDraftError } from '@/lib/support/wa-ai/quote-draft'
import { InboxError } from '@/lib/support/inbox/errors'

const SID = '11111111-1111-4111-8111-111111111111'
const P1 = '33333333-3333-4333-8333-333333333333'
const V1 = '44444444-4444-4444-8444-444444444444'
const M1 = '55555555-5555-4555-8555-555555555555'
const PARAMS = { params: Promise.resolve({ sessionId: SID }) }

const req = (method: string, path: string, body?: unknown) =>
  new NextRequest(`http://localhost/api/admin/whatsapp/chats/${SID}${path}`, { method, ...(body !== undefined ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) })
const admin = (scopes: string[]) => ({ adminId: 'admin-1', email: 'a@jeffi.in', role: 'admin', scopes })
const WRITE = ['whatsapp:read', 'whatsapp:write']
const metaChat = () => ({ id: SID, status: 'open', channel: 'whatsapp', wa_provider: 'meta', ticket_number: 'SUP-1' })

// [label, module, method, path, a valid body]
const ROUTES: Array<[string, Record<string, any>, 'PUT' | 'POST', string, unknown]> = [
  ['ai-timer', aiTimer, 'PUT', '/ai-timer', { minutes: 30 }],
  ['reminder', reminder, 'PUT', '/reminder', { at: '2030-01-01T10:00:00Z' }],
  ['products', products, 'POST', '/products', { items: [{ productId: P1 }] }],
  ['ai quote-draft', quoteDraft, 'POST', '/ai/quote-draft', { messageIds: [M1] }],
  ['quotations', quotations, 'POST', '/quotations', { items: [{ productId: P1, qty: 1 }], send: false }],
]

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(authenticateAdmin).mockResolvedValue(admin([...WRITE, 'quotations:write']) as any)
  vi.mocked(hasScope).mockImplementation(((_r: string, scopes: string[], scope: string) => scopes.includes(scope)) as any)
  vi.mocked(getSessionRow).mockResolvedValue(metaChat() as any)
  vi.mocked(getSessionDto).mockResolvedValue({ id: SID } as any)
  vi.mocked(queryOne).mockResolvedValue({ name: 'Asha', support_language: 'en' } as any)
})

describe.each(ROUTES)('%s', (_label, mod, method, path, body) => {
  it('401 without an admin', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null)
    expect((await mod[method](req(method, path, body), PARAMS)).status).toBe(401)
  })

  it('403 without whatsapp:write (read is not enough)', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(admin(['whatsapp:read', 'customers:write', 'quotations:write']) as any)
    expect((await mod[method](req(method, path, body), PARAMS)).status).toBe(403)
    expect(hasScope).toHaveBeenCalledWith('admin', expect.any(Array), 'whatsapp:write')
  })

  it('404 unless the chat is on the store\'s own WhatsApp number', async () => {
    vi.mocked(getSessionRow).mockResolvedValue({ ...metaChat(), wa_provider: 'twilio' } as any)
    expect((await mod[method](req(method, path, body), PARAMS)).status).toBe(404)
  })

  it('400 for a body that does not fit', async () => {
    const res = await mod[method](req(method, path, { nonsense: true }), PARAMS)
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBeTruthy()
  })
})

describe('PUT ai-timer', () => {
  it('sets the timer and answers with the chat', async () => {
    const res = await aiTimer.PUT(req('PUT', '/ai-timer', { minutes: 30, until: '2030-01-01T10:00:00Z' }), PARAMS)
    expect(setAiTimer).toHaveBeenCalledWith(SID, { minutes: 30, until: '2030-01-01T10:00:00Z' })
    expect(await res.json()).toEqual({ chat: { id: SID } })
  })

  it('null cancels it; out-of-range minutes are a 400', async () => {
    await aiTimer.PUT(req('PUT', '/ai-timer', { minutes: null }), PARAMS)
    expect(setAiTimer).toHaveBeenCalledWith(SID, { minutes: null, until: null })
    expect((await aiTimer.PUT(req('PUT', '/ai-timer', { minutes: 0 }), PARAMS)).status).toBe(400)
    expect((await aiTimer.PUT(req('PUT', '/ai-timer', { minutes: 1441 }), PARAMS)).status).toBe(400)
  })

  it('reports a rejected end time readably', async () => {
    vi.mocked(setAiTimer).mockRejectedValue(new TimerError('The end time must be in the future.'))
    const res = await aiTimer.PUT(req('PUT', '/ai-timer', { minutes: 10, until: '2020-01-01T00:00:00Z' }), PARAMS)
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'The end time must be in the future.' })
  })
})

describe('PUT reminder', () => {
  it('sets it as the signed-in admin and answers with the chat', async () => {
    const res = await reminder.PUT(req('PUT', '/reminder', { at: '2030-01-01T10:00:00Z', note: 'call back' }), PARAMS)
    expect(setReminder).toHaveBeenCalledWith(SID, { at: '2030-01-01T10:00:00Z', note: 'call back', adminId: null }, { adminId: 'admin-1' })
    expect(await res.json()).toEqual({ chat: { id: SID } })
  })

  it('at null clears; a past time is a readable error; adminId must be an id', async () => {
    await reminder.PUT(req('PUT', '/reminder', { at: null }), PARAMS)
    expect(vi.mocked(setReminder).mock.calls[0][1]).toMatchObject({ at: null })
    vi.mocked(setReminder).mockRejectedValue(new ReminderError('The reminder time must be in the future.'))
    expect(await (await reminder.PUT(req('PUT', '/reminder', { at: '2020-01-01T00:00:00Z' }), PARAMS)).json()).toEqual({ error: 'The reminder time must be in the future.' })
    expect((await reminder.PUT(req('PUT', '/reminder', { at: '2030-01-01T10:00:00Z', adminId: 'bala' }), PARAMS)).status).toBe(400)
  })
})

describe('POST products', () => {
  it('sends the picked products as the agent and returns the messages', async () => {
    vi.mocked(sendProductsToChat).mockResolvedValue([{ id: 'm1' }] as any)
    const res = await products.POST(req('POST', '/products', { items: [{ productId: P1, variantId: V1 }, { productId: P1 }] }), PARAMS)
    expect(sendProductsToChat).toHaveBeenCalledWith(expect.objectContaining({ id: SID }), [{ productId: P1, variantId: V1 }, { productId: P1, variantId: null }], { adminId: 'admin-1', name: 'Asha', lang: 'en' })
    expect(await res.json()).toEqual({ messages: [{ id: 'm1' }] })
  })

  it('1 to 10 items only', async () => {
    expect((await products.POST(req('POST', '/products', { items: [] }), PARAMS)).status).toBe(400)
    expect((await products.POST(req('POST', '/products', { items: Array.from({ length: 11 }, () => ({ productId: P1 })) }), PARAMS)).status).toBe(400)
  })

  it('a closed window is a 409 with its code', async () => {
    vi.mocked(sendProductsToChat).mockRejectedValue(new InboxError('The 24-hour window is closed.', 409, 'window_closed'))
    const res = await products.POST(req('POST', '/products', { items: [{ productId: P1 }] }), PARAMS)
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'The 24-hour window is closed.', code: 'window_closed' })
  })
})

describe('POST ai/quote-draft', () => {
  it('returns the draft for the selected messages', async () => {
    const draft = { summary: 'Nails', lines: [] }
    vi.mocked(draftQuoteFromMessages).mockResolvedValue(draft as any)
    const res = await quoteDraft.POST(req('POST', '/ai/quote-draft', { messageIds: [M1] }), PARAMS)
    expect(draftQuoteFromMessages).toHaveBeenCalledWith(expect.objectContaining({ id: SID }), [M1])
    expect(await res.json()).toEqual(draft)
  })

  it('needs 1 to 20 message ids, and passes the AI\'s readable failures on', async () => {
    expect((await quoteDraft.POST(req('POST', '/ai/quote-draft', { messageIds: [] }), PARAMS)).status).toBe(400)
    expect((await quoteDraft.POST(req('POST', '/ai/quote-draft', { messageIds: ['x'] }), PARAMS)).status).toBe(400)
    vi.mocked(draftQuoteFromMessages).mockRejectedValue(new InboxError("AI isn't included in this plan.", 403))
    const res = await quoteDraft.POST(req('POST', '/ai/quote-draft', { messageIds: [M1] }), PARAMS)
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: "AI isn't included in this plan." })
  })
})

describe('POST quotations', () => {
  it('403 without quotations:write even with whatsapp:write', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(admin(WRITE) as any)
    const res = await quotations.POST(req('POST', '/quotations', { items: [{ productId: P1, qty: 1 }], send: false }), PARAMS)
    expect(res.status).toBe(403)
    expect(createQuotationFromChat).not.toHaveBeenCalled()
  })

  it('creates the quotation and, with send, returns the message', async () => {
    vi.mocked(createQuotationFromChat).mockResolvedValue({ quotationId: 'q1', number: 'QT-1', editUrl: '/admin/quotations/q1', message: { id: 'm1' } } as any)
    const res = await quotations.POST(req('POST', '/quotations', { items: [{ productId: P1, variantId: V1, qty: 2 }], notes: 'thanks', send: true }), PARAMS)
    expect(createQuotationFromChat).toHaveBeenCalledWith(
      expect.objectContaining({ id: SID }),
      { adminId: 'admin-1', role: 'admin', scopes: [...WRITE, 'quotations:write'] },
      { items: [{ productId: P1, variantId: V1, qty: 2 }], notes: 'thanks', send: true },
      { adminId: 'admin-1', name: 'Asha', lang: 'en' }
    )
    expect(await res.json()).toEqual({ quotationId: 'q1', number: 'QT-1', editUrl: '/admin/quotations/q1', message: { id: 'm1' } })
  })

  it('needs items and an explicit send flag, with positive quantities', async () => {
    for (const body of [{ items: [], send: false }, { items: [{ productId: P1, qty: 0 }], send: false }, { items: [{ productId: P1, qty: 1 }] }]) {
      expect((await quotations.POST(req('POST', '/quotations', body), PARAMS)).status).toBe(400)
    }
  })

  it('reports draft and send failures with their status and code', async () => {
    vi.mocked(createQuotationFromChat).mockRejectedValueOnce(new QuoteDraftError('A product in this list is no longer in the catalogue.', 404))
    const body = { items: [{ productId: P1, qty: 1 }], send: true }
    expect((await quotations.POST(req('POST', '/quotations', body), PARAMS)).status).toBe(404)
    vi.mocked(createQuotationFromChat).mockRejectedValueOnce(new InboxError('Quotation QT-1 was created, but it could not be sent: window closed', 409, 'window_closed'))
    const res = await quotations.POST(req('POST', '/quotations', body), PARAMS)
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('window_closed')
  })
})
