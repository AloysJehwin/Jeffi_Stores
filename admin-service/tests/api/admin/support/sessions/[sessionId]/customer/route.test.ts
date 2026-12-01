import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/support/http', () => ({ adminChat: vi.fn() }))
vi.mock('@/lib/support/sessions', () => ({ getSessionRow: vi.fn() }))
vi.mock('@/lib/support/inbox/context', () => ({ buildOpsContext: vi.fn() }))
vi.mock('@/lib/support/inbox/customer', () => ({ linkOrCreateCustomer: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/support/sessions/[sessionId]/customer/route'
import { adminChat } from '@/lib/support/http'
import { getSessionRow } from '@/lib/support/sessions'
import { buildOpsContext } from '@/lib/support/inbox/context'
import { linkOrCreateCustomer } from '@/lib/support/inbox/customer'
import { InboxError } from '@/lib/support/inbox/errors'

const ctx = { params: Promise.resolve({ sessionId: 's1' }) }
const req = (body: unknown) => new NextRequest('http://localhost/api/admin/support/sessions/s1/customer', { method: 'POST', body: JSON.stringify(body) })
const deny = (status: number) => NextResponse.json({ error: 'no' }, { status })
const session = { id: 's1' }

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(adminChat).mockResolvedValue({ admin: { adminId: 'a1' }, session } as any)
  vi.mocked(getSessionRow).mockResolvedValue({ id: 's1', customer_id: 'c1' } as any)
  vi.mocked(buildOpsContext).mockResolvedValue({ matchedBy: 'phone' } as any)
})

describe('POST /api/admin/support/sessions/[sessionId]/customer', () => {
  it('rejects unauthenticated, missing scope and unknown sessions', async () => {
    for (const status of [401, 403, 404]) {
      vi.mocked(adminChat).mockResolvedValueOnce(deny(status))
      expect((await POST(req({ name: 'Ravi' }), ctx)).status).toBe(status)
    }
    expect(adminChat).toHaveBeenCalledWith(expect.anything(), 's1', 'customers:write')
    expect(linkOrCreateCustomer).not.toHaveBeenCalled()
  })

  it('rejects a missing name or a bad email', async () => {
    expect((await POST(req({ name: '  ' }), ctx)).status).toBe(400)
    expect((await POST(req({ name: 'Ravi', email: 'nope' }), ctx)).status).toBe(400)
    expect(linkOrCreateCustomer).not.toHaveBeenCalled()
  })

  it('links the customer and returns the rebuilt context', async () => {
    const res = await POST(req({ name: 'Ravi', email: 'ravi@example.com' }), ctx)
    expect(await res.json()).toEqual({ context: { matchedBy: 'phone' } })
    expect(linkOrCreateCustomer).toHaveBeenCalledWith(session, { name: 'Ravi', email: 'ravi@example.com' })
    expect(buildOpsContext).toHaveBeenCalledWith({ id: 's1', customer_id: 'c1' })
  })

  it('falls back to the loaded session when the reload finds none', async () => {
    vi.mocked(getSessionRow).mockResolvedValue(null as any)
    await POST(req({ name: 'Ravi' }), ctx)
    expect(buildOpsContext).toHaveBeenCalledWith(session)
  })

  it('maps an inbox error to its status and anything else to 500', async () => {
    vi.mocked(linkOrCreateCustomer).mockRejectedValueOnce(new InboxError('email taken', 409))
    const res = await POST(req({ name: 'Ravi' }), ctx)
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'email taken' })
    vi.mocked(linkOrCreateCustomer).mockRejectedValueOnce(new Error('db'))
    expect((await POST(req({ name: 'Ravi' }), ctx)).status).toBe(500)
  })
})
