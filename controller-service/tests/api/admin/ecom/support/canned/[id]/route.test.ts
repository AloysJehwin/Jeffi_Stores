import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const gate = vi.hoisted(() => ({ supportGate: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/access', () => gate)
const store = vi.hoisted(() => ({ updateCanned: vi.fn<(...a: any[]) => any>(), deleteCanned: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/store', () => store)
const audit = vi.hoisted(() => ({ controllerAudit: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/controller-auth/audit', () => audit)

import { PATCH, DELETE } from '@controller/app/api/(admin)/admin/ecom/support/canned/[id]/route'

const ID = '11111111-1111-4111-8111-111111111111'
const url = 'http://localhost/x'
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) })
const patch = (body: unknown, id = ID) => PATCH(new NextRequest(url, { method: 'PATCH', body: typeof body === 'string' ? body : JSON.stringify(body) }), ctx(id))
const del = (id = ID) => DELETE(new NextRequest(url, { method: 'DELETE' }), ctx(id))

beforeEach(() => {
  vi.clearAllMocks()
  gate.supportGate.mockResolvedValue({ controllerUserId: 'c-1', name: 'Asha Team', email: 'asha@jeffistores.in', role: 'owner' })
  store.updateCanned.mockResolvedValue({ id: ID, title: 'New', body: 'b' })
  store.deleteCanned.mockResolvedValue(true)
})

describe('PATCH canned', () => {
  it('passes the gate refusal through', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await patch({ title: 'a' })).status).toBe(401)
    expect(store.updateCanned).not.toHaveBeenCalled()
  })

  it.each([[{}], [{ title: '' }], [{ body: '  ' }], [{ title: 'x'.repeat(121) }], [{ body: 'x'.repeat(4001) }], ['not json']])('400s for a bad body %#', async body => {
    expect((await patch(body)).status).toBe(400)
    expect(store.updateCanned).not.toHaveBeenCalled()
  })

  it('404s for a bad uuid and when the lib returns null', async () => {
    expect((await patch({ title: 'a' }, 'nope')).status).toBe(404)
    expect(store.updateCanned).not.toHaveBeenCalled()
    store.updateCanned.mockResolvedValue(null)
    const res = await patch({ title: 'a' })
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'Canned reply not found' })
    expect(audit.controllerAudit).not.toHaveBeenCalled()
  })

  it('updates and audits', async () => {
    const res = await patch({ title: ' New ' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ reply: { id: ID, title: 'New', body: 'b' } })
    expect(store.updateCanned).toHaveBeenCalledWith(ID, { title: 'New' })
    expect(audit.controllerAudit.mock.calls[0][0]).toMatchObject({ action: 'update', entityType: 'owner_support_canned_reply', entityId: ID, summary: 'Canned reply edited: New' })
  })
})

describe('DELETE canned', () => {
  it('passes the gate refusal through', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await del()).status).toBe(401)
    expect(store.deleteCanned).not.toHaveBeenCalled()
  })

  it('404s for a bad uuid and when nothing was deleted', async () => {
    expect((await del('nope')).status).toBe(404)
    expect(store.deleteCanned).not.toHaveBeenCalled()
    store.deleteCanned.mockResolvedValue(false)
    expect((await del()).status).toBe(404)
    expect(audit.controllerAudit).not.toHaveBeenCalled()
  })

  it('deletes and audits', async () => {
    const res = await del()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect(store.deleteCanned).toHaveBeenCalledWith(ID)
    expect(audit.controllerAudit.mock.calls[0][0]).toMatchObject({ action: 'delete', entityType: 'owner_support_canned_reply', entityId: ID, summary: 'Canned reply deleted' })
  })
})
