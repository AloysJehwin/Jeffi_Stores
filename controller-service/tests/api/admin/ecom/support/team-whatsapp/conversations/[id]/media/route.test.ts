import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const gate = vi.hoisted(() => ({ supportGate: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/access', () => gate)
const audit = vi.hoisted(() => ({ controllerAudit: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/controller-auth/audit', () => audit)
const deliver = vi.hoisted(() => ({ MEDIA_MAX_BYTES: 8, sendMedia: vi.fn<(...a: any[]) => any>(), sendableMime: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/team-whatsapp/deliver', () => deliver)

import { POST } from '@controller/app/api/(admin)/admin/ecom/support/team-whatsapp/conversations/[id]/media/route'

const ID = '11111111-1111-4111-8111-111111111111'
const admin = { controllerUserId: 'c-1', name: 'Asha', email: 'asha@jeffistores.in', role: 'support' }
const MSG = { id: 'm-1', kind: 'media', status: 'sent', error: null }
// The raw-body upload: the file as the body, its name and caption in headers.
const upload = (bytes: number[], opts: { mime?: string; caption?: string; id?: string } = {}) =>
  POST(
    new NextRequest('http://localhost/x', {
      method: 'POST',
      body: new Uint8Array(bytes),
      headers: { 'content-type': opts.mime ?? 'image/png', 'x-file-name': 'shop.png', ...(opts.caption ? { 'x-upload-caption': opts.caption } : {}) },
    }),
    { params: Promise.resolve({ id: opts.id ?? ID }) }
  )

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  gate.supportGate.mockResolvedValue(admin)
  deliver.sendableMime.mockReturnValue(true)
  deliver.sendMedia.mockResolvedValue({ ok: true, message: MSG })
})

describe('POST /team-whatsapp/conversations/[id]/media', () => {
  it('passes the gate refusal through (reply)', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Forbidden' }, { status: 403 }))
    expect((await upload([1, 2])).status).toBe(403)
    expect(gate.supportGate.mock.calls[0][1]).toBe('reply')
    expect(deliver.sendMedia).not.toHaveBeenCalled()
  })

  it('sends the file with its caption, audited', async () => {
    const res = await upload([1, 2, 3], { caption: 'Your site' })
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ message: MSG })
    const [id, author, file, caption] = deliver.sendMedia.mock.calls[0]
    expect([id, author, caption]).toEqual([ID, { id: 'c-1', name: 'Asha' }, 'Your site'])
    expect(file).toMatchObject({ mime: 'image/png', name: 'shop.png' })
    expect(file.bytes.length).toBe(3)
    expect(audit.controllerAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'send', entityType: 'team_wa_conversation' }))
  })

  it('refuses no file (400), too large (413) and a type WhatsApp does not take (415)', async () => {
    expect((await upload([])).status).toBe(400)
    expect((await upload([1, 2, 3, 4, 5, 6, 7, 8, 9])).status).toBe(413)
    deliver.sendableMime.mockReturnValue(false)
    expect((await upload([1], { mime: 'image/svg+xml' })).status).toBe(415)
    expect(deliver.sendMedia).not.toHaveBeenCalled()
  })

  it('outside the window: 409 window_closed; a bad id 404', async () => {
    deliver.sendMedia.mockResolvedValue({ ok: false, code: 'window_closed' })
    const res = await upload([1])
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('window_closed')
    expect((await upload([1], { id: 'nope' })).status).toBe(404)
  })
})
