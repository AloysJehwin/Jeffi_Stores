import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const gate = vi.hoisted(() => ({ supportGate: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/access', () => gate)
const store = vi.hoisted(() => ({ listMembers: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/team-whatsapp/store', () => store)

import { GET } from '@controller/app/api/(admin)/admin/ecom/support/team-whatsapp/members/route'

const admin = { controllerUserId: 'c-1', name: 'Asha', email: 'asha@jeffistores.in', role: 'support' }
const get = (q = '') => GET(new NextRequest(`http://localhost/x${q}`))

beforeEach(() => {
  vi.clearAllMocks()
  gate.supportGate.mockResolvedValue(admin)
  store.listMembers.mockResolvedValue([{ id: 'u-1', name: 'Asha', role: 'support' }])
})

describe('GET /support/team-whatsapp/members', () => {
  it('passes the gate refusal through (read)', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Forbidden' }, { status: 403 }))
    expect((await get()).status).toBe(403)
    expect(gate.supportGate.mock.calls[0][1]).toBe('read')
    expect(store.listMembers).not.toHaveBeenCalled()
  })

  it('lists active members, of one team when ?role names a real one', async () => {
    expect(await (await get()).json()).toEqual({ members: [{ id: 'u-1', name: 'Asha', role: 'support' }] })
    expect(store.listMembers).toHaveBeenLastCalledWith(null)
    await get('?role=support')
    expect(store.listMembers).toHaveBeenLastCalledWith('support')
    await get('?role=owner')
    expect(store.listMembers).toHaveBeenLastCalledWith(null)
  })
})
