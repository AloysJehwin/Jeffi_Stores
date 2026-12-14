import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/support/http', () => ({ adminFor: vi.fn() }))
vi.mock('@/lib/support/inbox/chat', () => ({ findOrCreateWhatsAppChat: vi.fn(), sendTemplateToChat: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/support/new-chat/route'
import { adminFor } from '@/lib/support/http'
import { findOrCreateWhatsAppChat, sendTemplateToChat } from '@/lib/support/inbox/chat'
import { InboxError } from '@/lib/support/inbox/errors'

const req = (body: unknown) => new NextRequest('http://localhost/api/admin/support/new-chat', { method: 'POST', body: JSON.stringify(body) })
const deny = (status: number) => NextResponse.json({ error: 'no' }, { status })
const session = { id: 's1' }
const body = { phone: '+919900000000', name: 'Ravi', slug: 'hello', variables: { '1': 'Ravi' } }

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(adminFor).mockResolvedValue({ adminId: 'a1' } as any)
  vi.mocked(findOrCreateWhatsAppChat).mockResolvedValue({ session } as any)
})

describe('POST /api/admin/support/new-chat', () => {
  it('rejects unauthenticated and missing customers:write', async () => {
    vi.mocked(adminFor).mockResolvedValueOnce(deny(401))
    expect((await POST(req(body))).status).toBe(401)
    vi.mocked(adminFor).mockResolvedValueOnce(deny(403))
    expect((await POST(req(body))).status).toBe(403)
    expect(adminFor).toHaveBeenCalledWith(expect.anything(), 'customers:write')
    expect(findOrCreateWhatsAppChat).not.toHaveBeenCalled()
  })

  it('rejects a body without a usable phone or template', async () => {
    expect((await POST(req({ ...body, phone: '1' }))).status).toBe(400)
    expect((await POST(req({ ...body, slug: '' }))).status).toBe(400)
    expect((await POST(req({ phone: body.phone }))).status).toBe(400)
    expect(sendTemplateToChat).not.toHaveBeenCalled()
  })

  it('opens the chat, sends the template and returns the session id', async () => {
    const res = await POST(req(body))
    expect(await res.json()).toEqual({ sessionId: 's1' })
    expect(findOrCreateWhatsAppChat).toHaveBeenCalledWith({ phone: '+919900000000', name: 'Ravi', via: 'customer' })
    expect(sendTemplateToChat).toHaveBeenCalledWith(session, { adminId: 'a1' }, { slug: 'hello', variables: { '1': 'Ravi' } })
  })

  it('defaults the variables to none', async () => {
    await POST(req({ phone: body.phone, slug: 'hello' }))
    expect(sendTemplateToChat).toHaveBeenCalledWith(session, { adminId: 'a1' }, { slug: 'hello', variables: {} })
  })

  it('maps an inbox error to its status and anything else to 500', async () => {
    vi.mocked(sendTemplateToChat).mockRejectedValueOnce(new InboxError('template not approved', 422))
    const res = await POST(req(body))
    expect(res.status).toBe(422)
    expect(await res.json()).toEqual({ error: 'template not approved' })
    vi.mocked(sendTemplateToChat).mockRejectedValueOnce(new Error('db'))
    expect((await POST(req(body))).status).toBe(500)
  })
})
