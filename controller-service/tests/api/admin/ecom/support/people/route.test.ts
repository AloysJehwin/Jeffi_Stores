import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('server-only', () => ({}))
const gate = vi.hoisted(() => ({ supportGate: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/access', () => gate)
const inbox = vi.hoisted(() => ({ listPeople: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/inbox', () => inbox)

import { GET } from '@controller/app/api/(admin)/admin/ecom/support/people/route'

const admin = { controllerUserId: 'c-1', name: 'Test Member', email: 'member@example.test', role: 'support' }
const PAGE = { people: [{ key: 'o:owner-1', id: 'conv-1' }], counts: { mine: 1, unassigned: 0, open: 2, pending: 0, automated: 0 }, nextCursor: 'next' }
const get = (params: Record<string, string> = {}) => GET(new NextRequest(`http://localhost/api/admin/ecom/support/people?${new URLSearchParams(params)}`))

beforeEach(() => {
  vi.clearAllMocks()
  gate.supportGate.mockResolvedValue(admin)
  inbox.listPeople.mockResolvedValue(PAGE)
})

describe('GET /support/people', () => {
  it('passes the gate refusal through (read)', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await get()).status).toBe(401)
    expect(gate.supportGate.mock.calls[0][1]).toBe('read')
    expect(inbox.listPeople).not.toHaveBeenCalled()
  })

  it('the open view by default, as the caller', async () => {
    const res = await get()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(PAGE)
    expect(inbox.listPeople).toHaveBeenCalledWith({ view: 'open', channel: null, q: null, cursor: null, me: { id: 'c-1', role: 'support' } })
  })

  it('passes the view, channel, trimmed search and cursor', async () => {
    await get({ view: 'mine', channel: 'email', q: '  Test Owner  ', cursor: 'abc' })
    expect(inbox.listPeople).toHaveBeenCalledWith({ view: 'mine', channel: 'email', q: 'Test Owner', cursor: 'abc', me: { id: 'c-1', role: 'support' } })
  })

  it('an unknown view or channel falls back; a blank search is none; a long one is cut to 120', async () => {
    await get({ view: 'everything', channel: 'sms', q: '   ' })
    expect(inbox.listPeople.mock.calls[0][0]).toMatchObject({ view: 'open', channel: null, q: null })
    await get({ q: 'x'.repeat(130) })
    expect(inbox.listPeople.mock.calls[1][0].q).toBe('x'.repeat(120))
  })

  it.each(['mine', 'unassigned', 'open', 'pending', 'automated', 'resolved', 'all'])('keeps the %s view', async view => {
    await get({ view })
    expect(inbox.listPeople.mock.calls[0][0].view).toBe(view)
  })
})
