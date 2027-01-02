import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({
  requireAdminScope: vi.fn(),
  planGate: vi.fn(),
  quote: vi.fn(),
  chat: vi.fn(),
  text: vi.fn(),
  mail: vi.fn(),
  remind: vi.fn(),
}))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: m.requireAdminScope }))
vi.mock('@/lib/auth/plan-gate', () => ({ currentTenantPlanGate: m.planGate }))
vi.mock('@/lib/enquiries/quote', () => ({ quoteEnquiry: m.quote }))
vi.mock('@/lib/enquiries/reply', () => ({ enquiryChat: m.chat, textBuyer: m.text, mailBuyer: m.mail }))
vi.mock('@/lib/enquiries/follow-up', () => ({ remindOfEnquiry: m.remind }))
vi.mock('@/lib/support/http', () => ({ agentRef: async (a: { adminId: string }) => ({ adminId: a.adminId, name: 'Staff' }) }))
vi.mock('@/lib/i18n/api-text', () => ({ adminApi: async (key: string, p?: Record<string, string>) => (p ? `${key}(${Object.values(p).join(', ')})` : key) }))

import { POST as quotation } from '@admin/app/api/(admin)/admin/enquiries/[id]/quotation/route'
import { GET as chat, POST as whatsapp } from '@admin/app/api/(admin)/admin/enquiries/[id]/whatsapp/route'
import { POST as mail } from '@admin/app/api/(admin)/admin/enquiries/[id]/mail/route'
import { POST as reminder } from '@admin/app/api/(admin)/admin/enquiries/[id]/reminder/route'
import { QuoteDraftError } from '@/lib/support/wa-ai/quote-draft'
import { InboxError } from '@/lib/support/inbox/errors'

const ID = '6f1d2c3b-0000-4000-8000-000000000001'
const ALL = ['enquiries:write', 'quotations:write', 'customers:read', 'customers:write', 'mailer:write', 'tasks:write']
const as = (scopes: string[]) => m.requireAdminScope.mockResolvedValue({ adminId: 'a1', role: 'moderator', scopes })
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) })
const req = (body?: unknown) => new NextRequest('https://admin.jeffistores.in/api/admin/enquiries/x/y', { method: body === undefined ? 'GET' : 'POST', body: body === undefined ? undefined : JSON.stringify(body) })
const LETTER = { subject: 'Your enquiry', body: 'It is in stock.' }
const later = () => new Date(Date.now() + 86_400_000).toISOString()

beforeEach(() => {
  vi.clearAllMocks()
  as(ALL)
  m.planGate.mockResolvedValue({ allowed: true })
  m.quote.mockResolvedValue({ quotationId: 'q1', number: 'QT/1', created: true })
  m.chat.mockResolvedValue({ state: 'ready' })
  m.text.mockResolvedValue({ chat: { id: 's1', href: '/admin/whatsapp?chat=s1' } })
  m.mail.mockResolvedValue('sent')
  m.remind.mockResolvedValue({ key: 'TASK-1', remindAt: '2026-12-27T04:30:00.000Z' })
})

describe('what one press does with an enquiry', () => {
  it('needs the enquiry scope, and the scope of what it does', async () => {
    m.requireAdminScope.mockResolvedValue(NextResponse.json({}, { status: 403 }))
    for (const call of [() => quotation(req({}), ctx()), () => whatsapp(req({ text: 'Hi' }), ctx()), () => mail(req(LETTER), ctx()), () => reminder(req({ remindAt: later() }), ctx())]) {
      expect((await call()).status).toBe(403)
      expect(m.requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'enquiries:write')
    }
    expect((await chat(req(), ctx())).status).toBe(403)
    expect(m.requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'enquiries:read')
    as(['enquiries:write'])
    for (const res of [await quotation(req({}), ctx()), await chat(req(), ctx()), await whatsapp(req({ text: 'Hi' }), ctx()), await mail(req(LETTER), ctx()), await reminder(req({ remindAt: later() }), ctx())]) expect(res.status).toBe(403)
    for (const f of [m.quote, m.chat, m.text, m.mail, m.remind]) expect(f).not.toHaveBeenCalled()
  })

  it('knows no enquiry by another kind of id', async () => {
    for (const res of [
      await quotation(req({}), ctx('x')),
      await chat(req(), ctx('x')),
      await whatsapp(req({ text: 'Hi' }), ctx('x')),
      await mail(req(LETTER), ctx('x')),
      await reminder(req({ remindAt: later() }), ctx('x')),
    ])
      expect(res.status).toBe(404)
  })

  it('makes a quotation, or opens the one that is there', async () => {
    const made = await quotation(req({}), ctx())
    expect(made.status).toBe(201)
    expect(await made.json()).toEqual({ quotationId: 'q1', number: 'QT/1', created: true })
    expect(m.quote).toHaveBeenCalledWith(ID, { adminId: 'a1', role: 'moderator', scopes: ALL })
    m.quote.mockResolvedValue({ quotationId: 'q1', number: 'QT/1', created: false })
    expect((await quotation(req({}), ctx())).status).toBe(200)
    m.quote.mockResolvedValue(null)
    expect((await quotation(req({}), ctx())).status).toBe(404)
    m.quote.mockRejectedValue(new QuoteDraftError('The quotation could not be created.', 502))
    expect((await quotation(req({}), ctx())).status).toBe(502)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    m.quote.mockRejectedValue(new Error('Test Buyer 9000000001'))
    const failed = await quotation(req({}), ctx())
    expect(failed.status).toBe(500)
    expect(await failed.json()).toEqual({ error: 'theQuotationCouldNotBeCreated' })
    expect(JSON.stringify(log.mock.calls)).not.toContain('9000000001')
    log.mockRestore()
  })

  it('answers on WhatsApp in the name of who pressed send', async () => {
    expect(await (await chat(req(), ctx())).json()).toEqual({ state: 'ready' })
    expect((await whatsapp(req({}), ctx())).status).toBe(400)
    expect((await whatsapp(req({ text: 'It is in stock' }), ctx())).status).toBe(200)
    expect(m.text).toHaveBeenCalledWith({ adminId: 'a1', name: 'Staff' }, ID, { text: 'It is in stock' })
    m.text.mockRejectedValue(new InboxError('This enquiry has no WhatsApp number', 422, 'no_phone'))
    expect((await whatsapp(req({ text: 'x' }), ctx())).status).toBe(422)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    m.text.mockRejectedValue(new Error('down'))
    expect(await (await whatsapp(req({ text: 'x' }), ctx())).json()).toEqual({ error: 'enquiryWhatsAppFailed' })
    log.mockRestore()
  })

  it('answers by mail', async () => {
    expect((await mail(req(LETTER), ctx())).status).toBe(200)
    expect(m.mail).toHaveBeenCalledWith(ID, LETTER)
    expect((await mail(req({ subject: ' ', body: 'x' }), ctx())).status).toBe(400)
    for (const [outcome, status, error] of [
      ['missing', 404, 'notFound'],
      ['no_mail', 400, 'enquiryNoMail'],
      ['failed', 502, 'failedToSendEmail'],
    ] as const) {
      m.mail.mockResolvedValue(outcome)
      const res = await mail(req(LETTER), ctx())
      expect(res.status).toBe(status)
      expect(await res.json()).toEqual({ error })
    }
  })

  it('reminds the caller, in words without the buyer', async () => {
    const at = later()
    const res = await reminder(req({ remindAt: at, note: 'Ask for the drawing' }), ctx())
    expect(res.status).toBe(201)
    const [id, viewer, input, title] = m.remind.mock.calls[0]
    expect([id, viewer.id, input]).toEqual([ID, 'a1', { remindAt: at, note: 'Ask for the drawing' }])
    expect(await title('IndiaMART', 'Angle grinder')).toBe('enquiryFollowUpProduct(IndiaMART, Angle grinder)')
    expect(await title('IndiaMART', null)).toBe('enquiryFollowUp(IndiaMART)')
    expect((await reminder(req({ remindAt: 'tomorrow' }), ctx())).status).toBe(400)
    m.remind.mockResolvedValue(null)
    expect((await reminder(req({ remindAt: at }), ctx())).status).toBe(404)
  })
})
