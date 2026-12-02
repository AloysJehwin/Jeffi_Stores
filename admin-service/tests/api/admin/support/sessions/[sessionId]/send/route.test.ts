import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/support/http', () => ({ adminChat: vi.fn(), agentRef: vi.fn() }))
vi.mock('@/lib/support/inbox/send', () => ({ sendToChat: vi.fn(), recordScopes: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/support/sessions/[sessionId]/send/route'
import { adminChat, agentRef } from '@/lib/support/http'
import { sendToChat, recordScopes } from '@/lib/support/inbox/send'
import { InboxError } from '@/lib/support/inbox/errors'

const ctx = { params: Promise.resolve({ sessionId: 's1' }) }
const ID = '3f2b8f0e-5a41-4c43-9d1b-0a9d3f6b7c10'
const req = (body: unknown) => new NextRequest('http://localhost/api/admin/support/sessions/s1/send', { method: 'POST', body: JSON.stringify(body) })
const deny = (status: number) => NextResponse.json({ error: 'no' }, { status })
const session = { id: 's1', status: 'open' }
const admin = (scopes: string[]) => ({ adminId: 'a1', role: 'admin', scopes })

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(adminChat).mockResolvedValue({ admin: admin(['orders:read']), session } as any)
  vi.mocked(agentRef).mockResolvedValue({ adminId: 'a1', name: 'Agent', lang: 'en' } as any)
  vi.mocked(recordScopes).mockReturnValue(['orders:read'])
})

describe('POST /api/admin/support/sessions/[sessionId]/send', () => {
  it('rejects unauthenticated and missing customers:write', async () => {
    vi.mocked(adminChat).mockResolvedValueOnce(deny(401))
    expect((await POST(req({ kind: 'order_status', orderId: ID }), ctx)).status).toBe(401)
    vi.mocked(adminChat).mockResolvedValueOnce(deny(403))
    expect((await POST(req({ kind: 'order_status', orderId: ID }), ctx)).status).toBe(403)
    expect(adminChat).toHaveBeenCalledWith(expect.anything(), 's1', 'customers:write')
    expect(sendToChat).not.toHaveBeenCalled()
  })

  it('rejects a body that is not one of the kinds', async () => {
    expect((await POST(req({ kind: 'nope' }), ctx)).status).toBe(400)
    expect((await POST(req({ kind: 'payment_link', orderId: 'x' }), ctx)).status).toBe(400)
  })

  it('needs the record scope too', async () => {
    vi.mocked(adminChat).mockResolvedValue({ admin: admin([]), session } as any)
    expect((await POST(req({ kind: 'order_status', orderId: ID }), ctx)).status).toBe(403)
    expect(sendToChat).not.toHaveBeenCalled()
  })

  it('returns 409 for a closed chat', async () => {
    vi.mocked(adminChat).mockResolvedValue({ admin: admin(['orders:read']), session: { ...session, status: 'closed' } } as any)
    expect((await POST(req({ kind: 'order_status', orderId: ID }), ctx)).status).toBe(409)
  })

  it('maps window_closed to 409 with its code', async () => {
    vi.mocked(sendToChat).mockRejectedValue(new InboxError('closed', 409, 'window_closed'))
    const res = await POST(req({ kind: 'upi_qr', orderId: ID }), ctx)
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'closed', code: 'window_closed' })
  })

  it('returns the sent message', async () => {
    vi.mocked(sendToChat).mockResolvedValue({ id: 'm1' } as any)
    const res = await POST(req({ kind: 'order_status', orderId: ID }), ctx)
    expect(await res.json()).toEqual({ message: { id: 'm1' } })
    expect(sendToChat).toHaveBeenCalledWith(expect.objectContaining({ session }), { kind: 'order_status', orderId: ID })
  })
})
