import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('server-only', () => ({}))
const gate = vi.hoisted(() => ({ supportGate: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/access', () => gate)
const inbox = vi.hoisted(() => ({ getPerson: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/inbox', () => inbox)
const tpl = vi.hoisted(() => {
  class TemplatesUnavailable extends Error {}
  return { sendPersonTemplate: vi.fn<(...a: any[]) => any>(), TemplatesUnavailable }
})
vi.mock('@controller/lib/owner-support/templates', () => tpl)
const audit = vi.hoisted(() => ({ controllerAudit: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/controller-auth/audit', () => audit)

import { POST } from '@controller/app/api/(admin)/admin/ecom/support/people/[id]/template/route'

const ID = '11111111-1111-4111-8111-111111111111'
const OID = '22222222-2222-4222-8222-222222222222'
const TEAM = '33333333-3333-4333-8333-333333333333'
const admin = { controllerUserId: 'c-1', name: 'Test Member', email: 'member@example.test', role: 'support' }
const PERSON = { key: 'o:owner-1', id: ID, name: 'Test Owner' }
const AFTER = { ...PERSON, status: 'pending' }
const url = 'http://localhost/api/admin/ecom/support/people/x/template'
const post = (body: unknown, id = ID) =>
  POST(new NextRequest(url, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }), { params: Promise.resolve({ id }) })
const ownerSent = {
  ok: true,
  message: { id: 'm-1', at: '2026-12-20T10:00:00.000Z', channel: 'whatsapp', number: 'ecom', owner: { id: 'm-1', status: 'sent', error: null } },
  target: { kind: 'owner', id: OID },
}

beforeEach(() => {
  vi.clearAllMocks()
  inbox.getPerson.mockReset()
  gate.supportGate.mockResolvedValue(admin)
  inbox.getPerson.mockResolvedValue(PERSON)
  tpl.sendPersonTemplate.mockResolvedValue(ownerSent)
})

describe('POST /support/people/[id]/template', () => {
  it('passes the gate refusal through (reply)', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await post({ slug: 'support/hello' })).status).toBe(401)
    expect(gate.supportGate.mock.calls[0][1]).toBe('reply')
    expect(tpl.sendPersonTemplate).not.toHaveBeenCalled()
  })

  it.each([[{}], [{ slug: '   ' }], [{ slug: 'x'.repeat(201) }], [{ slug: 'a', variables: { '1': 'x'.repeat(1001) } }], [{ slug: 'a', variables: { '1': 5 } }], ['not json']])(
    '400s for a bad body %#',
    async body => {
      expect((await post(body)).status).toBe(400)
      expect(tpl.sendPersonTemplate).not.toHaveBeenCalled()
    }
  )

  it('404s for a bad uuid and an unknown person', async () => {
    expect((await post({ slug: 'support/hello' }, 'nope')).status).toBe(404)
    inbox.getPerson.mockResolvedValue(null)
    const res = await post({ slug: 'support/hello' })
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'Conversation not found' })
    expect(tpl.sendPersonTemplate).not.toHaveBeenCalled()
  })

  it('503s when the templates cannot be read; any other error is thrown', async () => {
    tpl.sendPersonTemplate.mockRejectedValue(new tpl.TemplatesUnavailable('down'))
    const res = await post({ slug: 'support/hello' })
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ code: 'templates_down' })
    tpl.sendPersonTemplate.mockRejectedValue(new Error('boom'))
    await expect(post({ slug: 'support/hello' })).rejects.toThrow('boom')
    expect(audit.controllerAudit).not.toHaveBeenCalled()
  })

  it.each([
    ['marketing_consent', 409, { error: 'Invalid body', code: 'marketing_consent' }],
    ['template_header', 409, { error: 'Invalid body', code: 'template_header' }],
    ['template_fields', 409, { error: 'Invalid body', code: 'template_fields' }],
    ['template_unavailable', 409, { error: 'Not found', code: 'template_unavailable' }],
    ['no_phone', 409, { error: 'Invalid body', code: 'no_phone' }],
    ['suppressed', 409, { error: 'This number is on the do-not-contact list.', code: 'suppressed' }],
    ['not_found', 404, { error: 'Conversation not found' }],
  ])('a refusal (%s) answers %i with its code, nothing audited', async (code, status, body) => {
    tpl.sendPersonTemplate.mockResolvedValue({ ok: false, code })
    const res = await post({ slug: 'support/hello' })
    expect(res.status).toBe(status)
    expect(await res.json()).toEqual(body)
    expect(audit.controllerAudit).not.toHaveBeenCalled()
  })

  it('sends the template to the person as the caller and audits it on the owner conversation', async () => {
    inbox.getPerson.mockResolvedValueOnce(PERSON).mockResolvedValueOnce(AFTER)
    const res = await post({ slug: '  support/hello ', variables: { '1': 'Test Owner' } })
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ message: ownerSent.message, person: AFTER })
    expect(tpl.sendPersonTemplate).toHaveBeenCalledWith(PERSON, { slug: 'support/hello', variables: { '1': 'Test Owner' } }, { id: 'c-1', name: 'Test Member' })
    expect(audit.controllerAudit.mock.calls[0][0]).toMatchObject({
      actorId: 'c-1',
      action: 'send',
      entityType: 'owner_support_conversation',
      entityId: OID,
      summary: 'Support WhatsApp template support/hello: sent',
    })
    expect(audit.controllerAudit.mock.calls[0][0].metadata).toEqual({ messageId: 'm-1', template: 'support/hello', number: 'ecom', status: 'sent', error: null, source: 'support' })
  })

  it('a member confirming that a lead agreed is passed on and audited; anything but true is refused', async () => {
    const lead = { ...PERSON, team: { id: TEAM }, channels: [{ channel: 'whatsapp', number: 'team', reachable: false, refusal: 'no_consent' }] }
    inbox.getPerson.mockResolvedValue(lead)
    tpl.sendPersonTemplate.mockResolvedValue({ ...ownerSent, target: { kind: 'team', id: TEAM } })
    expect((await post({ slug: 'support/hello', consent: false })).status).toBe(400)
    expect((await post({ slug: 'support/hello', consent: true })).status).toBe(201)
    expect(tpl.sendPersonTemplate.mock.calls).toEqual([[lead, { slug: 'support/hello', variables: {}, consent: true }, { id: 'c-1', name: 'Test Member' }]])
    expect(audit.controllerAudit.mock.calls[0][0].metadata).toMatchObject({ consentRecorded: true })
  })

  it('no variables means none; a Team template is audited on the Team chat', async () => {
    tpl.sendPersonTemplate.mockResolvedValue({
      ok: true,
      message: { id: 'tm-1', at: '2026-12-20T10:00:00.000Z', channel: 'whatsapp', number: 'team', team: { id: 'tm-1', status: 'captured', error: null } },
      target: { kind: 'team', id: TEAM },
    })
    expect((await post({ slug: 'lead/follow-up' })).status).toBe(201)
    expect(tpl.sendPersonTemplate.mock.calls[0][1]).toEqual({ slug: 'lead/follow-up', variables: {} })
    expect(audit.controllerAudit.mock.calls[0][0]).toMatchObject({ entityType: 'team_wa_conversation', entityId: TEAM, summary: 'Support WhatsApp template lead/follow-up: captured' })
    expect(audit.controllerAudit.mock.calls[0][0].metadata).toMatchObject({ number: 'team', status: 'captured', error: null })
  })
})
