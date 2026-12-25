import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('server-only', () => ({}))
const gate = vi.hoisted(() => ({ supportGate: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/access', () => gate)
const start = vi.hoisted(() => ({ searchStartTargets: vi.fn<(...a: any[]) => any>(), startConversation: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/start', () => start)
const tpl = vi.hoisted(() => {
  class TemplatesUnavailable extends Error {}
  return { TemplatesUnavailable }
})
vi.mock('@controller/lib/owner-support/templates', () => tpl)
const audit = vi.hoisted(() => ({ controllerAudit: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/controller-auth/audit', () => audit)

import { GET, POST } from '@controller/app/api/(admin)/admin/ecom/support/start/route'

const OWNER = '11111111-1111-4111-8111-111111111111'
const LEAD = '22222222-2222-4222-8222-222222222222'
const CONV = '33333333-3333-4333-8333-333333333333'
const admin = { controllerUserId: 'c-1', name: 'Test Member', email: 'member@example.test', role: 'support' }
const url = 'http://localhost/api/admin/ecom/support/start'
const post = (body: unknown) => POST(new NextRequest(url, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }))
const TEMPLATE = { slug: 'support/hello', variables: { '1': 'Test Owner' } }
const started = (kind: 'owner' | 'team', consentRecorded = false) => ({
  ok: true,
  id: CONV,
  kind,
  consentRecorded,
  message: kind === 'team' ? { id: 'tm-1', team: { id: 'tm-1', status: 'sent' } } : { id: 'm-1', owner: { id: 'm-1', status: 'sent' } },
})

beforeEach(() => {
  vi.clearAllMocks()
  gate.supportGate.mockResolvedValue(admin)
  start.searchStartTargets.mockResolvedValue([{ kind: 'owner', id: OWNER }])
  start.startConversation.mockResolvedValue(started('owner'))
})

describe('GET /support/start', () => {
  it('passes the gate refusal through (read)', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await GET(new NextRequest(`${url}?q=Test`))).status).toBe(401)
    expect(gate.supportGate.mock.calls[0][1]).toBe('read')
    expect(start.searchStartTargets).not.toHaveBeenCalled()
  })

  it('searches owners and leads for ?q', async () => {
    const res = await GET(new NextRequest(`${url}?q=Test`))
    expect(await res.json()).toEqual({ targets: [{ kind: 'owner', id: OWNER }] })
    expect(start.searchStartTargets).toHaveBeenCalledWith('Test')
    await GET(new NextRequest(url))
    expect(start.searchStartTargets).toHaveBeenLastCalledWith('')
  })
})

describe('POST /support/start', () => {
  it('passes the gate refusal through (reply)', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await post({ to: { kind: 'owner', id: OWNER }, channel: 'whatsapp', template: TEMPLATE })).status).toBe(401)
    expect(gate.supportGate.mock.calls[0][1]).toBe('reply')
    expect(start.startConversation).not.toHaveBeenCalled()
  })

  it.each([
    [{}],
    [{ to: { kind: 'owner', id: 'x' }, channel: 'whatsapp', template: TEMPLATE }],
    [{ to: { kind: 'someone', id: OWNER }, channel: 'whatsapp', template: TEMPLATE }],
    [{ to: { kind: 'owner', id: OWNER }, channel: 'sms', template: TEMPLATE }],
    // a typed number needs the member's word that the person agreed to be written to
    [{ to: { kind: 'phone', phone: '+15555550123' }, channel: 'whatsapp', template: TEMPLATE }],
    [{ to: { kind: 'phone', phone: '+15555550123', consent: false }, channel: 'whatsapp', template: TEMPLATE }],
    [{ to: { kind: 'phone', phone: '12345', consent: true }, channel: 'whatsapp', template: TEMPLATE }],
    [{ to: { kind: 'owner', id: OWNER }, channel: 'whatsapp', template: { slug: '' } }],
    [{ to: { kind: 'owner', id: OWNER }, channel: 'email', subject: 'Hi', body: 'x'.repeat(4001) }],
    ['not json'],
  ])('400s for a bad body %#', async body => {
    expect((await post(body)).status).toBe(400)
    expect(start.startConversation).not.toHaveBeenCalled()
  })

  it.each([
    [{ to: { kind: 'lead', id: LEAD }, channel: 'email', subject: 'Hi', body: 'Hello' }],
    [{ to: { kind: 'owner', id: OWNER }, channel: 'email', body: 'Hello' }],
    [{ to: { kind: 'owner', id: OWNER }, channel: 'email', subject: 'Hi' }],
    [{ to: { kind: 'owner', id: OWNER }, channel: 'whatsapp' }],
    [{ to: { kind: 'phone', phone: '+15555550123', consent: true }, channel: 'whatsapp', body: 'Hello' }],
  ])('400s when email lacks an owner, subject or text, or WhatsApp a template %#', async body => {
    const res = await post(body)
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Invalid body' })
    expect(start.startConversation).not.toHaveBeenCalled()
  })

  it('503s when the templates cannot be read; any other error is thrown', async () => {
    start.startConversation.mockRejectedValue(new tpl.TemplatesUnavailable('down'))
    const res = await post({ to: { kind: 'owner', id: OWNER }, channel: 'whatsapp', template: TEMPLATE })
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: 'Not found', code: 'templates_down' })
    start.startConversation.mockRejectedValue(new Error('boom'))
    await expect(post({ to: { kind: 'owner', id: OWNER }, channel: 'whatsapp', template: TEMPLATE })).rejects.toThrow('boom')
  })

  it.each([
    ['not_found', 404, { error: 'Contact not found' }],
    ['bad_phone', 400, { error: 'Invalid body', code: 'bad_phone' }],
    ['no_consent', 409, { error: 'They have not agreed to WhatsApp messages yet. Wait until they write to you.', code: 'no_consent' }],
    ['no_number', 409, { error: 'No Team WhatsApp number is bound. Bind one in Providers → Numbers.', code: 'no_number' }],
    ['no_phone', 409, { error: 'Invalid body', code: 'no_phone' }],
    ['marketing_consent', 409, { error: 'Invalid body', code: 'marketing_consent' }],
    ['template_unavailable', 409, { error: 'Not found', code: 'template_unavailable' }],
  ])('a refusal (%s) answers %i, nothing audited', async (code, status, body) => {
    start.startConversation.mockResolvedValue({ ok: false, code })
    const res = await post({ to: { kind: 'lead', id: LEAD }, channel: 'whatsapp', template: TEMPLATE })
    expect(res.status).toBe(status)
    expect(await res.json()).toEqual(body)
    expect(audit.controllerAudit).not.toHaveBeenCalled()
  })

  it('WhatsApp to an owner: started as the caller, audited on the owner conversation', async () => {
    const res = await post({ to: { kind: 'owner', id: OWNER }, channel: 'whatsapp', template: TEMPLATE })
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ id: CONV })
    expect(start.startConversation).toHaveBeenCalledWith({ to: { kind: 'owner', id: OWNER }, channel: 'whatsapp', template: TEMPLATE }, { id: 'c-1', name: 'Test Member' })
    expect(audit.controllerAudit.mock.calls[0][0]).toMatchObject({
      actorId: 'c-1',
      action: 'start',
      entityType: 'owner_support_conversation',
      entityId: CONV,
      summary: 'Support conversation started by whatsapp: sent',
    })
    expect(audit.controllerAudit.mock.calls[0][0].metadata).toEqual({
      to: 'owner',
      channel: 'whatsapp',
      template: 'support/hello',
      messageId: 'm-1',
      status: 'sent',
      consentConfirmedBy: null,
      source: 'support',
    })
  })

  it('a typed number: the confirmed consent is audited with who confirmed it', async () => {
    start.startConversation.mockResolvedValue(started('team', true))
    const res = await post({ to: { kind: 'phone', phone: ' +15555550123 ', consent: true }, channel: 'whatsapp', template: { slug: 'lead/hello' } })
    expect(res.status).toBe(201)
    expect(start.startConversation.mock.calls[0][0]).toEqual({
      to: { kind: 'phone', phone: '+15555550123', name: null, consent: true },
      channel: 'whatsapp',
      template: { slug: 'lead/hello', variables: {} },
    })
    expect(audit.controllerAudit.mock.calls[0][0]).toMatchObject({ action: 'start', entityType: 'team_wa_conversation', entityId: CONV })
    expect(audit.controllerAudit.mock.calls[0][0].metadata).toMatchObject({ to: 'phone', template: 'lead/hello', messageId: 'tm-1', status: 'sent', consentConfirmedBy: 'c-1' })
  })

  it('a typed number keeps the name written', async () => {
    start.startConversation.mockResolvedValue(started('team', true))
    await post({ to: { kind: 'phone', phone: '+15555550123', name: ' Lead Person ', consent: true }, channel: 'whatsapp', template: TEMPLATE })
    expect(start.startConversation.mock.calls[0][0].to).toEqual({ kind: 'phone', phone: '+15555550123', name: 'Lead Person', consent: true })
  })

  it('email to an owner: the subject and text, no template', async () => {
    const res = await post({ to: { kind: 'owner', id: OWNER }, channel: 'email', subject: ' Your store ', body: ' Hello ', template: TEMPLATE })
    expect(res.status).toBe(201)
    expect(start.startConversation.mock.calls[0][0]).toEqual({ to: { kind: 'owner', id: OWNER }, channel: 'email', subject: 'Your store', body: 'Hello' })
    expect(audit.controllerAudit.mock.calls[0][0]).toMatchObject({ summary: 'Support conversation started by email: sent' })
    expect(audit.controllerAudit.mock.calls[0][0].metadata).toMatchObject({ to: 'owner', channel: 'email', template: null, consentConfirmedBy: null })
  })
})
