import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const gate = vi.hoisted(() => ({ supportGate: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/access', () => gate)
const audit = vi.hoisted(() => ({ controllerAudit: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/controller-auth/audit', () => audit)
const wa = vi.hoisted(() => ({ markWhatsAppRead: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/shared/whatsapp', () => wa)
const cap = vi.hoisted(() => ({ captureMode: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/outreach/whatsapp', () => cap)
const pane = vi.hoisted(() => ({ contactPane: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/team-whatsapp/contact-pane', () => pane)
const store = vi.hoisted(() => ({
  getConversation: vi.fn<(...a: any[]) => any>(),
  getMember: vi.fn<(...a: any[]) => any>(),
  hasTeamNumber: vi.fn<(...a: any[]) => any>(),
  lastInboundProviderId: vi.fn<(...a: any[]) => any>(),
  toConversation: vi.fn<(...a: any[]) => any>(),
  updateConversation: vi.fn<(...a: any[]) => any>(),
}))
vi.mock('@controller/lib/team-whatsapp/store', () => store)
const take = vi.hoisted(() => ({ setTakeover: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/team-whatsapp/takeover', () => take)

import { GET, PATCH } from '@controller/app/api/(admin)/admin/ecom/support/team-whatsapp/conversations/[id]/route'

const ID = '11111111-1111-4111-8111-111111111111'
const MEMBER = '22222222-2222-4222-8222-222222222222'
const admin = { controllerUserId: 'c-1', name: 'Asha', email: 'asha@jeffistores.in', role: 'support' }
const CONV = { id: ID, contactId: 'ct-1', status: 'open', assigneeRole: null, assigneeId: null, unread: 2 }
const get = (id = ID) => GET(new NextRequest('http://localhost/x'), { params: Promise.resolve({ id }) })
const patch = (body: unknown, id = ID) =>
  PATCH(new NextRequest('http://localhost/x', { method: 'PATCH', body: JSON.stringify(body) }), { params: Promise.resolve({ id }) })

beforeEach(() => {
  vi.clearAllMocks()
  gate.supportGate.mockResolvedValue(admin)
  cap.captureMode.mockReturnValue(false)
  pane.contactPane.mockResolvedValue({ contactId: 'ct-1' })
  store.getConversation.mockResolvedValue(CONV)
  store.getMember.mockResolvedValue({ id: MEMBER, name: 'Ravi', role: 'support' })
  store.hasTeamNumber.mockResolvedValue(true)
  store.lastInboundProviderId.mockResolvedValue('wamid.9')
  store.updateConversation.mockResolvedValue({ id: ID })
  store.toConversation.mockImplementation(() => ({ ...CONV, unread: 0, status: 'resolved' }))
  take.setTakeover.mockResolvedValue({ id: ID })
})

describe('GET /team-whatsapp/conversations/[id]', () => {
  it('passes the gate refusal through (read)', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await get()).status).toBe(401)
    expect(gate.supportGate.mock.calls[0][1]).toBe('read')
  })

  it('the chat and its contact pane; marks nothing read', async () => {
    expect(await (await get()).json()).toEqual({ conversation: CONV, contact: { contactId: 'ct-1' } })
    expect(pane.contactPane).toHaveBeenCalledWith('ct-1')
    expect(store.updateConversation).not.toHaveBeenCalled()
    expect(wa.markWhatsAppRead).not.toHaveBeenCalled()
  })

  it('404s for a bad or unknown id', async () => {
    expect((await get('nope')).status).toBe(404)
    store.getConversation.mockResolvedValue(null)
    expect((await get()).status).toBe(404)
  })
})

describe('PATCH /team-whatsapp/conversations/[id]', () => {
  it('marking read needs reply (the receipt reaches the lead): unread clears and WhatsApp gets the receipt', async () => {
    const res = await patch({ read: true })
    expect(res.status).toBe(200)
    expect(gate.supportGate.mock.calls.map(c => c[1])).toEqual(['reply'])
    expect(store.updateConversation).toHaveBeenCalledWith(ID, { read: true })
    expect(wa.markWhatsAppRead).toHaveBeenCalledWith('wamid.9', 'team')
    expect(audit.controllerAudit).not.toHaveBeenCalled()
  })

  it('no read receipt in capture mode', async () => {
    cap.captureMode.mockReturnValue(true)
    await patch({ read: true })
    expect(wa.markWhatsAppRead).not.toHaveBeenCalled()
  })

  it('status and assignment need manage; a refusal stops it', async () => {
    gate.supportGate.mockResolvedValueOnce(admin).mockResolvedValueOnce(NextResponse.json({ error: 'Forbidden' }, { status: 403 }))
    expect((await patch({ status: 'resolved' })).status).toBe(403)
    expect(gate.supportGate.mock.calls.map(c => c[1])).toEqual(['reply', 'manage'])
    expect(store.updateConversation).not.toHaveBeenCalled()
  })

  it('assigns to a team and a member, audited', async () => {
    const res = await patch({ status: 'resolved', assigneeRole: 'support', assigneeId: MEMBER })
    expect(res.status).toBe(200)
    expect(store.updateConversation).toHaveBeenCalledWith(ID, { status: 'resolved', assigneeRole: 'support', assigneeId: MEMBER })
    expect(audit.controllerAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'update', entityType: 'team_wa_conversation', entityId: ID }))
  })

  it('takeover needs reply: takes the lead over as the caller, audited', async () => {
    const res = await patch({ takeover: true })
    expect(res.status).toBe(200)
    expect(gate.supportGate.mock.calls.map(c => c[1])).toEqual(['reply'])
    expect(take.setTakeover).toHaveBeenCalledWith(ID, true, { id: 'c-1', name: 'Asha' })
    expect(audit.controllerAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'update', entityType: 'team_wa_conversation', entityId: ID }))
  })

  it('hands back a taken-over lead; a no-op change touches nothing', async () => {
    store.getConversation.mockResolvedValue({ ...CONV, takenOverAt: '2026-12-21T06:00:00.000Z' })
    await patch({ takeover: false })
    expect(take.setTakeover).toHaveBeenCalledWith(ID, false, { id: 'c-1', name: 'Asha' })
    take.setTakeover.mockClear()
    await patch({ takeover: true })
    expect(take.setTakeover).not.toHaveBeenCalled()
  })

  it('a refused reply gate stops a takeover and a read receipt', async () => {
    gate.supportGate.mockResolvedValueOnce(NextResponse.json({ error: 'Forbidden' }, { status: 403 }))
    expect((await patch({ takeover: true })).status).toBe(403)
    expect(take.setTakeover).not.toHaveBeenCalled()
    gate.supportGate.mockResolvedValueOnce(NextResponse.json({ error: 'Forbidden' }, { status: 403 }))
    expect((await patch({ read: true })).status).toBe(403)
    expect(wa.markWhatsAppRead).not.toHaveBeenCalled()
  })

  it('400s an unknown member, an empty or invalid body; 404s an unknown chat', async () => {
    store.getMember.mockResolvedValue(null)
    expect((await patch({ assigneeId: MEMBER })).status).toBe(400)
    expect((await patch({})).status).toBe(400)
    expect((await patch({ assigneeRole: 'owner' })).status).toBe(400)
    store.getConversation.mockResolvedValue(null)
    expect((await patch({ read: true })).status).toBe(404)
    expect(store.updateConversation).not.toHaveBeenCalled()
  })
})
