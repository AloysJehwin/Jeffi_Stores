import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/support/http', () => ({ adminChat: vi.fn() }))
vi.mock('@/lib/support/inbox/chat', () => ({ sendTemplateToChat: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/support/sessions/[sessionId]/template/route'
import { adminChat } from '@/lib/support/http'
import { sendTemplateToChat } from '@/lib/support/inbox/chat'
import { InboxError } from '@/lib/support/inbox/errors'

const ctx = { params: Promise.resolve({ sessionId: 's1' }) }
const req = (body: unknown) => new NextRequest('http://localhost/api/admin/support/sessions/s1/template', { method: 'POST', body: JSON.stringify(body) })
const deny = (status: number) => NextResponse.json({ error: 'no' }, { status })
const session = { id: 's1', status: 'open' }

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(adminChat).mockResolvedValue({ admin: { adminId: 'a1' }, session } as any)
})

describe('POST /api/admin/support/sessions/[sessionId]/template', () => {
  it('rejects unauthenticated and missing customers:write', async () => {
    vi.mocked(adminChat).mockResolvedValueOnce(deny(401))
    expect((await POST(req({ slug: 'hello' }), ctx)).status).toBe(401)
    vi.mocked(adminChat).mockResolvedValueOnce(deny(403))
    expect((await POST(req({ slug: 'hello' }), ctx)).status).toBe(403)
    expect(adminChat).toHaveBeenCalledWith(expect.anything(), 's1', 'customers:write')
    expect(sendTemplateToChat).not.toHaveBeenCalled()
  })

  it('returns 409 for a closed chat', async () => {
    vi.mocked(adminChat).mockResolvedValue({ admin: { adminId: 'a1' }, session: { ...session, status: 'closed' } } as any)
    expect((await POST(req({ slug: 'hello' }), ctx)).status).toBe(409)
    expect(sendTemplateToChat).not.toHaveBeenCalled()
  })

  it('rejects a missing slug or non-string variables', async () => {
    expect((await POST(req({}), ctx)).status).toBe(400)
    expect((await POST(req({ slug: 'hello', variables: { '1': 5 } }), ctx)).status).toBe(400)
  })

  it('sends the template and returns the message', async () => {
    vi.mocked(sendTemplateToChat).mockResolvedValue({ id: 'm1' } as any)
    const res = await POST(req({ slug: 'hello', variables: { '1': 'Ravi' } }), ctx)
    expect(await res.json()).toEqual({ message: { id: 'm1' } })
    expect(sendTemplateToChat).toHaveBeenCalledWith(session, { adminId: 'a1' }, { slug: 'hello', variables: { '1': 'Ravi' } })
  })

  it('maps an inbox error to its status and anything else to 500', async () => {
    vi.mocked(sendTemplateToChat).mockRejectedValueOnce(new InboxError('not approved', 422))
    const res = await POST(req({ slug: 'hello' }), ctx)
    expect(res.status).toBe(422)
    expect(await res.json()).toEqual({ error: 'not approved' })
    vi.mocked(sendTemplateToChat).mockRejectedValueOnce(new Error('db'))
    expect((await POST(req({ slug: 'hello' }), ctx)).status).toBe(500)
  })
})
