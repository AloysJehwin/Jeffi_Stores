import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const gate = vi.hoisted(() => ({ supportGate: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/access', () => gate)
const store = vi.hoisted(() => ({ listCanned: vi.fn<(...a: any[]) => any>(), createCanned: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/store', () => store)
const audit = vi.hoisted(() => ({ controllerAudit: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/controller-auth/audit', () => audit)

import { GET, POST } from '@controller/app/api/(admin)/admin/ecom/support/canned/route'

const url = 'http://localhost/api/admin/ecom/support/canned'
const post = (body: unknown) => POST(new NextRequest(url, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }))

beforeEach(() => {
  vi.clearAllMocks()
  gate.supportGate.mockResolvedValue({ controllerUserId: 'c-1', name: 'Asha Team', email: 'asha@jeffistores.in', role: 'owner' })
  store.listCanned.mockResolvedValue([{ id: 'c-1' }])
  store.createCanned.mockResolvedValue({ id: 'c-2', title: 'Hello', body: 'Hi' })
})

describe('/support/canned', () => {
  it('GET passes the gate refusal through and lists replies', async () => {
    gate.supportGate.mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await GET(new NextRequest(url))).status).toBe(401)
    expect(store.listCanned).not.toHaveBeenCalled()
    const res = await GET(new NextRequest(url))
    expect(await res.json()).toEqual({ replies: [{ id: 'c-1' }] })
    expect(gate.supportGate.mock.calls[1][1]).toBe('read')
  })

  it('POST passes the gate refusal through', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await post({ title: 'a', body: 'b' })).status).toBe(401)
    expect(store.createCanned).not.toHaveBeenCalled()
    expect(gate.supportGate.mock.calls[0][1]).toBe('manage')
  })

  it.each([[{}], [{ title: '  ', body: 'b' }], [{ title: 'a', body: '' }], [{ title: 'x'.repeat(121), body: 'b' }], [{ title: 'a', body: 'x'.repeat(4001) }], ['not json']])('POST 400s for a bad body %#', async body => {
    expect((await post(body)).status).toBe(400)
    expect(store.createCanned).not.toHaveBeenCalled()
  })

  it('POST creates (201) and audits', async () => {
    const res = await post({ title: ' Hello ', body: ' Hi ' })
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ reply: { id: 'c-2', title: 'Hello', body: 'Hi' } })
    expect(store.createCanned).toHaveBeenCalledWith('Hello', 'Hi', 'c-1')
    expect(audit.controllerAudit.mock.calls[0][0]).toMatchObject({
      actorId: 'c-1', actorEmail: 'asha@jeffistores.in',
      action: 'create',
      entityType: 'owner_support_canned_reply',
      entityId: 'c-2',
      summary: 'Canned reply added: Hello',
    })
  })
})
