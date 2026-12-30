import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => {
  class EraseRefusedError extends Error {}
  class EraseConfirmNeededError extends EraseRefusedError {
    constructor(public paidUntil: string) {
      super(`paid up to ${paidUntil}`)
    }
  }
  return {
  EraseConfirmNeededError,
  detail: vi.fn(), suppress: vi.fn(), restore: vi.fn(), transition: vi.fn(), ensureRun: vi.fn(), handOff: vi.fn(), resume: vi.fn(),
  RestoreRefusedError: class RestoreRefusedError extends Error {},
  erase: vi.fn(), recordEvent: vi.fn(),
  EraseRefusedError,
  markDnd: vi.fn(),
  DndRefusedError: class DndRefusedError extends Error {},
  }
})
vi.mock('@controller/lib/outreach/dnd-checked', () => ({ DND_EVIDENCE: ['consent', 'checked'], markDndChecked: m.markDnd, DndRefusedError: m.DndRefusedError }))
vi.mock('@controller/lib/outreach/erase', () => ({ eraseContact: m.erase, EraseRefusedError: m.EraseRefusedError, EraseConfirmNeededError: m.EraseConfirmNeededError }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@controller/lib/outreach/contacts', () => ({ getContactDetail: m.detail }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: m.recordEvent }))
vi.mock('@controller/lib/outreach/agent/runtime', () => ({ ensureRun: m.ensureRun }))
vi.mock('@controller/lib/outreach/agent/runs', () => ({ handOff: m.handOff, resume: m.resume }))
vi.mock('@controller/lib/outreach/suppress', () => ({ addSuppression: m.suppress, restoreContact: m.restore, RestoreRefusedError: m.RestoreRefusedError }))
vi.mock('@controller/lib/outreach/state', () => ({
  transition: m.transition,
  RESTORABLE: ['suppressed', 'opted_out'],
  InvalidTransitionError: class InvalidTransitionError extends Error {},
  ContactNotFoundError: class ContactNotFoundError extends Error {},
}))

import { GET, PATCH, DELETE } from '@controller/app/api/(admin)/admin/ecom/outreach/contacts/[id]/route'
import { InvalidTransitionError } from '@controller/lib/outreach/state'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const ID = '33333333-3333-3333-3333-333333333333'
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) })
const url = 'http://localhost/api/admin/ecom/outreach/contacts/' + ID
const patch = (body: unknown, id = ID) => PATCH(new NextRequest(url, { method: 'PATCH', body: JSON.stringify(body) }), ctx(id))
const contact = { id: ID, phone: '+919876543210', status: 'no_answer', opted_out_at: null, dnd_status: 'clear' }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.detail.mockResolvedValue({ contact, calls: [], messages: [], events: [], agent: { run: null, tasks: [] } })
  m.transition.mockResolvedValue({})
  m.restore.mockResolvedValue({})
  m.suppress.mockResolvedValue({ phone: contact.phone, contactsSuppressed: 1 })
  m.ensureRun.mockResolvedValue({ run: { id: 'r1' }, skill: {} })
  m.handOff.mockResolvedValue(undefined)
  m.resume.mockResolvedValue(true)
})

describe('/api/admin/ecom/outreach/contacts/[id]', () => {
  it("dnd_checked clears the number with the admin's word (consent or checked) and returns the contact", async () => {
    m.markDnd.mockResolvedValue([ID])
    const r = await patch({ action: 'dnd_checked', evidence: 'consent' })
    expect(r.status).toBe(200)
    expect(m.markDnd).toHaveBeenCalledWith(contact.phone, 'consent', { id: 'a1', label: 'admin:a1' })
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
    await patch({ action: 'dnd_checked', evidence: 'checked' })
    expect(m.markDnd).toHaveBeenLastCalledWith(contact.phone, 'checked', { id: 'a1', label: 'admin:a1' })
  })

  it('dnd_checked needs the evidence, refuses another, and 409s for a number on the DND list', async () => {
    expect((await patch({ action: 'dnd_checked' })).status).toBe(400)
    expect((await patch({ action: 'dnd_checked', evidence: 'imported' })).status).toBe(400)
    expect(m.markDnd).not.toHaveBeenCalled()
    m.markDnd.mockRejectedValueOnce(new m.DndRefusedError('This number is on the do-not-disturb list, so it is not called'))
    const r = await patch({ action: 'dnd_checked', evidence: 'checked' })
    expect(r.status).toBe(409)
    expect((await r.json()).error).toMatch(/do-not-disturb list/)
  })

  it('401 / 403 gates', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await GET(new NextRequest(url), ctx())).status).toBe(401)
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    expect((await patch({ action: 'requeue' })).status).toBe(403)
    vi.mocked(isPlatformAdmin).mockReturnValue(false)
    expect((await GET(new NextRequest(url), ctx())).status).toBe(403)
    expect(m.transition).not.toHaveBeenCalled()
  })

  it('GET returns the contact with calls, messages and events; 404 when missing', async () => {
    expect(await (await GET(new NextRequest(url), ctx())).json()).toMatchObject({ contact: { id: ID }, calls: [], messages: [], events: [] })
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'ecom_outreach:read')
    m.detail.mockResolvedValueOnce(null)
    expect((await GET(new NextRequest(url), ctx())).status).toBe(404)
    expect((await GET(new NextRequest(url), ctx('nope'))).status).toBe(400)
  })

  it('PATCH 400s on an action outside the manual five', async () => {
    expect((await patch({ action: 'published' })).status).toBe(400)
    expect((await patch({})).status).toBe(400)
    expect((await patch({ action: 'requeue' }, 'nope')).status).toBe(400)
  })

  it('GET carries the agent run and tasks', async () => {
    expect(await (await GET(new NextRequest(url), ctx())).json()).toMatchObject({ agent: { run: null, tasks: [] } })
  })

  it('handoff makes sure a run exists, then hands the lead to the team with the note as the reason', async () => {
    expect((await patch({ action: 'handoff', note: 'wants a person' })).status).toBe(200)
    expect(m.ensureRun).toHaveBeenCalledWith(contact)
    expect(m.handOff).toHaveBeenCalledWith({ contactId: ID, reason: 'wants a person', channel: 'follow_up', actor: expect.any(String), now: expect.any(Date) })
    expect(m.transition).not.toHaveBeenCalled()
    await patch({ action: 'handoff' })
    expect(m.handOff.mock.calls[1][0].reason).toBe('Handed off by an admin')
  })

  it('resume restarts a handed-off agent; 409 when nothing is handed off', async () => {
    expect((await patch({ action: 'resume' })).status).toBe(200)
    expect(m.resume).toHaveBeenCalledWith(ID, expect.any(String), expect.any(Date))
    m.resume.mockResolvedValueOnce(false)
    expect((await patch({ action: 'resume' })).status).toBe(409)
  })

  it('answered keeps who answered what they asked on a call, and moves nothing', async () => {
    expect((await patch({ action: 'answered' })).status).toBe(200)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'ecom_outreach:write')
    expect(m.recordEvent).toHaveBeenCalledWith(ID, 'question_answered', { actor: expect.any(String), data: { note: null } })
    expect(m.transition).not.toHaveBeenCalled()
  })

  it('requeue resets the attempts', async () => {
    expect((await patch({ action: 'requeue', note: 'try again' })).status).toBe(200)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'ecom_outreach:write')
    expect(m.transition).toHaveBeenCalledWith(contact, 'queued', expect.objectContaining({ set: expect.objectContaining({ attempts: 0 }) }))
  })

  it('requeue of a suppressed contact goes through restore without lifting the list; a refusal is a 409', async () => {
    const suppressed = { ...contact, status: 'suppressed', opted_out_at: '2026-11-01' }
    m.detail.mockResolvedValue({ contact: suppressed, calls: [], messages: [], events: [] })
    m.restore.mockRejectedValueOnce(new m.RestoreRefusedError('This number is on the suppression list.'))
    const res = await patch({ action: 'requeue' })
    expect(res.status).toBe(409)
    expect(m.restore).toHaveBeenCalledWith(suppressed, expect.objectContaining({ lift: false }))
    expect(m.transition).not.toHaveBeenCalled()
  })

  it('restore lifts the suppression and queues the contact', async () => {
    const suppressed = { ...contact, status: 'suppressed', opted_out_at: '2026-11-01' }
    m.detail.mockResolvedValue({ contact: suppressed, calls: [], messages: [], events: [] })
    expect((await patch({ action: 'restore', note: 'asked to be called' })).status).toBe(200)
    expect(m.restore).toHaveBeenCalledWith(suppressed, expect.objectContaining({ lift: true, note: 'asked to be called' }))
  })

  it('refuses to requeue a DND contact', async () => {
    m.detail.mockResolvedValue({ contact: { ...contact, dnd_status: 'dnd' }, calls: [], messages: [], events: [] })
    expect((await patch({ action: 'requeue' })).status).toBe(409)
    expect(m.transition).not.toHaveBeenCalled()
  })

  it('suppress goes through the suppression list', async () => {
    expect((await patch({ action: 'suppress' })).status).toBe(200)
    expect(m.suppress).toHaveBeenCalledWith('+919876543210', expect.objectContaining({ source: 'admin' }))
  })

  it('not_interested moves the status; an invalid move is a 409', async () => {
    expect((await patch({ action: 'not_interested' })).status).toBe(200)
    expect(m.transition).toHaveBeenCalledWith(contact, 'not_interested', expect.anything())
    m.transition.mockRejectedValueOnce(new InvalidTransitionError('claimed', 'not_interested'))
    expect((await patch({ action: 'not_interested' })).status).toBe(409)
  })
})

describe('DELETE /api/admin/ecom/outreach/contacts/[id]', () => {
  const del = (id = ID) => DELETE(new NextRequest(url, { method: 'DELETE' }), ctx(id))

  it('deletes the contact and its Showcase', async () => {
    m.erase.mockResolvedValue({ siteDeleted: true, recordings: 1, images: 2 })
    const res = await del()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, siteDeleted: true, recordings: 1, images: 2 })
    expect(m.erase).toHaveBeenCalledWith(ID, expect.any(String), { otherAccount: false })
  })

  it('404s an unknown contact and 400s a bad id', async () => {
    m.erase.mockResolvedValue(null)
    expect((await del()).status).toBe(404)
    expect((await del('nope')).status).toBe(400)
  })

  it('409s a refusal with its reason', async () => {
    m.erase.mockRejectedValue(new m.EraseRefusedError('A call to this contact is live. Delete the data once it ends.'))
    const res = await del()
    expect(res.status).toBe(409)
    expect((await res.json()).error).toMatch(/call to this contact is live/)
  })

  it('another account\'s paid site: 409 with needsConfirm, and the confirmation passed on when the request carries it', async () => {
    m.erase.mockRejectedValueOnce(new m.EraseConfirmNeededError('2027-01-03'))
    const res = await del()
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ needsConfirm: true, paidUntil: '2027-01-03' })
    m.erase.mockResolvedValueOnce({ siteDeleted: true })
    expect((await DELETE(new NextRequest(`${url}?otherAccount=1`, { method: 'DELETE' }), ctx(ID))).status).toBe(200)
    expect(m.erase).toHaveBeenLastCalledWith(ID, expect.any(String), { otherAccount: true })
  })

  it('needs write access', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'Forbidden' }, { status: 403 }) as any)
    expect((await del()).status).toBe(403)
    expect(m.erase).not.toHaveBeenCalled()
  })
})
