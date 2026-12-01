import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/support/http', () => ({ adminChat: vi.fn() }))
vi.mock('@/lib/support/inbox/record', () => ({ convertChatQuotation: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/support/sessions/[sessionId]/quotations/[quotationId]/convert/route'
import { adminChat } from '@/lib/support/http'
import { convertChatQuotation } from '@/lib/support/inbox/record'
import { InboxError } from '@/lib/support/inbox/errors'

const ctx = { params: Promise.resolve({ sessionId: 's1', quotationId: 'q1' }) }
const req = () => new NextRequest('http://localhost/api/admin/support/sessions/s1/quotations/q1/convert', { method: 'POST' })
const deny = (status: number) => NextResponse.json({ error: 'no' }, { status })
const session = { id: 's1' }
const admin = (scopes: string[]) => ({ adminId: 'a1', role: 'admin', scopes })

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(adminChat).mockResolvedValue({ admin: admin(['quotations:write']), session } as any)
})

describe('POST /api/admin/support/sessions/[sessionId]/quotations/[quotationId]/convert', () => {
  it('rejects unauthenticated and missing customers:write', async () => {
    vi.mocked(adminChat).mockResolvedValueOnce(deny(401))
    expect((await POST(req(), ctx)).status).toBe(401)
    vi.mocked(adminChat).mockResolvedValueOnce(deny(403))
    expect((await POST(req(), ctx)).status).toBe(403)
    expect(adminChat).toHaveBeenCalledWith(expect.anything(), 's1', 'customers:write')
    expect(convertChatQuotation).not.toHaveBeenCalled()
  })

  it('needs quotations:write too', async () => {
    vi.mocked(adminChat).mockResolvedValue({ admin: admin([]), session } as any)
    expect((await POST(req(), ctx)).status).toBe(403)
    expect(convertChatQuotation).not.toHaveBeenCalled()
  })

  it('converts the quotation and returns the result', async () => {
    vi.mocked(convertChatQuotation).mockResolvedValue({ orderId: 'o1' } as any)
    const res = await POST(req(), ctx)
    expect(await res.json()).toEqual({ orderId: 'o1' })
    expect(convertChatQuotation).toHaveBeenCalledWith(session, admin(['quotations:write']), 'q1')
  })

  it('maps an inbox error to its status and anything else to 500', async () => {
    vi.mocked(convertChatQuotation).mockRejectedValueOnce(new InboxError('not accepted', 409))
    const res = await POST(req(), ctx)
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'not accepted' })
    vi.mocked(convertChatQuotation).mockRejectedValueOnce(new Error('db'))
    expect((await POST(req(), ctx)).status).toBe(500)
  })
})
