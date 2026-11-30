import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const gate = vi.hoisted(() => ({ supportGate: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/access', () => gate)
const store = vi.hoisted(() => ({ listConversations: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/store', () => store)

import { GET } from '@controller/app/api/(admin)/admin/ecom/support/conversations/route'

const TID = '11111111-1111-4111-8111-111111111111'
const get = (qs = '') => GET(new NextRequest(`http://localhost/api/admin/ecom/support/conversations${qs}`))

beforeEach(() => {
  vi.clearAllMocks()
  gate.supportGate.mockResolvedValue({ adminId: 'a-1', controllerUserId: null, name: 'Asha Team', email: 'admin@jeffistores.in', scopes: [] })
  store.listConversations.mockResolvedValue({ conversations: [], counts: {}, nextCursor: null })
})

describe('GET /api/admin/ecom/support/conversations', () => {
  it('passes the gate refusal through', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    const res = await get()
    expect(res.status).toBe(401)
    expect(store.listConversations).not.toHaveBeenCalled()
    expect(gate.supportGate.mock.calls[0][1]).toBe('read')
  })

  it('applies defaults and passes me', async () => {
    const res = await get()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ conversations: [], counts: {}, nextCursor: null })
    expect(store.listConversations).toHaveBeenCalledWith({ view: 'open', me: null, q: null, channel: null, tenantId: null, cursor: null })
  })

  it('parses valid filters', async () => {
    await get(`?view=mine&channel=whatsapp&tenantId=${TID}&q=%20hello%20&cursor=abc`)
    expect(store.listConversations).toHaveBeenCalledWith({ view: 'mine', me: null, q: 'hello', channel: 'whatsapp', tenantId: TID, cursor: 'abc' })
  })

  it('falls back for a bad view, channel and tenantId', async () => {
    await get('?view=nope&channel=fax&tenantId=not-a-uuid')
    expect(store.listConversations).toHaveBeenCalledWith(expect.objectContaining({ view: 'open', channel: null, tenantId: null }))
  })

  it('trims q to 120 chars and nulls a blank one', async () => {
    await get(`?q=${'x'.repeat(200)}`)
    expect(store.listConversations.mock.calls[0][0].q).toBe('x'.repeat(120))
    await get('?q=%20%20')
    expect(store.listConversations.mock.calls[1][0].q).toBeNull()
  })
})
