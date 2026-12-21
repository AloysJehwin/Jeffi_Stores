import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const gate = vi.hoisted(() => ({ supportGate: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/access', () => gate)
const deliver = vi.hoisted(() => ({ mediaBytes: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/team-whatsapp/deliver', () => deliver)
const store = vi.hoisted(() => ({ getMessageRow: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/team-whatsapp/store', () => store)

import { GET } from '@controller/app/api/(admin)/admin/ecom/support/team-whatsapp/conversations/[id]/messages/[messageId]/media/route'

const ID = '11111111-1111-4111-8111-111111111111'
const MID = '33333333-3333-4333-8333-333333333333'
const admin = { controllerUserId: 'c-1', name: 'Asha', email: 'asha@jeffistores.in', role: 'support' }
const get = (id = ID, messageId = MID) => GET(new NextRequest('http://localhost/x'), { params: Promise.resolve({ id, messageId }) })

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  gate.supportGate.mockResolvedValue(admin)
  store.getMessageRow.mockResolvedValue({ id: MID, media: { kind: 'image', mime: 'image/jpeg', name: 'shop.jpg', ref: 'MEDIA1' } })
  deliver.mediaBytes.mockResolvedValue({ bytes: Buffer.from([1, 2, 3]), mime: 'image/jpeg' })
})

describe('GET /team-whatsapp/conversations/[id]/messages/[messageId]/media', () => {
  it('passes the gate refusal through (read)', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await get()).status).toBe(401)
    expect(gate.supportGate.mock.calls[0][1]).toBe('read')
    expect(store.getMessageRow).not.toHaveBeenCalled()
  })

  it('streams the bytes, never a provider URL', async () => {
    const res = await get()
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/jpeg')
    expect(res.headers.get('content-disposition')).toBe('inline; filename="shop.jpg"')
    expect(Buffer.from(await res.arrayBuffer())).toEqual(Buffer.from([1, 2, 3]))
    expect(store.getMessageRow).toHaveBeenCalledWith(ID, MID)
    expect(deliver.mediaBytes).toHaveBeenCalledWith({ kind: 'image', mime: 'image/jpeg', name: 'shop.jpg', ref: 'MEDIA1' })
  })

  it('anything but plain media downloads instead of opening in place', async () => {
    deliver.mediaBytes.mockResolvedValue({ bytes: Buffer.from('<svg/>'), mime: 'image/svg+xml' })
    expect((await get()).headers.get('content-disposition')).toMatch(/^attachment;/)
  })

  it('404s a message without a file or a bad id; 502 when the provider fails', async () => {
    expect((await get('nope')).status).toBe(404)
    store.getMessageRow.mockResolvedValueOnce({ id: MID, media: null })
    expect((await get()).status).toBe(404)
    deliver.mediaBytes.mockRejectedValue(new Error('expired'))
    expect((await get()).status).toBe(502)
  })
})
