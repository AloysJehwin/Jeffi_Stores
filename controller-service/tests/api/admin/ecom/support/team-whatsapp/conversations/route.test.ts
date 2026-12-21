import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const gate = vi.hoisted(() => ({ supportGate: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/access', () => gate)
const store = vi.hoisted(() => ({ listConversations: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/team-whatsapp/store', () => store)

import { GET } from '@controller/app/api/(admin)/admin/ecom/support/team-whatsapp/conversations/route'

const admin = { controllerUserId: 'c-1', name: 'Asha', email: 'asha@jeffistores.in', role: 'support' }
const PAGE = { conversations: [{ id: 'conv-1' }], nextCursor: null, counts: { mine: 1, team: 2, unassigned: 0, open: 3, pending: 0, resolved: 1, all: 4 } }
const get = (q = '') => GET(new NextRequest(`http://localhost/x${q}`))

beforeEach(() => {
  vi.clearAllMocks()
  gate.supportGate.mockResolvedValue(admin)
  store.listConversations.mockResolvedValue(PAGE)
})

describe('GET /support/team-whatsapp/conversations', () => {
  it('passes the gate refusal through (read)', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await get()).status).toBe(401)
    expect(gate.supportGate.mock.calls[0][1]).toBe('read')
    expect(store.listConversations).not.toHaveBeenCalled()
  })

  it('one page for the view, as the caller and their team', async () => {
    const res = await get('?view=team&q=%20Ravi%20&cursor=abc')
    expect(await res.json()).toEqual(PAGE)
    expect(store.listConversations).toHaveBeenCalledWith({ view: 'team', me: { id: 'c-1', role: 'support' }, q: 'Ravi', cursor: 'abc' })
  })

  it('an unknown view falls back to open; an empty search is none', async () => {
    await get('?view=nope&q=%20')
    expect(store.listConversations).toHaveBeenCalledWith({ view: 'open', me: { id: 'c-1', role: 'support' }, q: null, cursor: null })
  })
})
