import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/support/http', () => ({ adminChat: vi.fn() }))
vi.mock('@/lib/support/inbox/context', () => ({ buildOpsContext: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/support/sessions/[sessionId]/context/route'
import { adminChat } from '@/lib/support/http'
import { buildOpsContext } from '@/lib/support/inbox/context'

const ctx = { params: Promise.resolve({ sessionId: 's1' }) }
const req = () => new NextRequest('http://localhost/api/admin/support/sessions/s1/context')
const deny = (status: number) => NextResponse.json({ error: 'no' }, { status })
const session = { id: 's1' }

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(adminChat).mockResolvedValue({ admin: { adminId: 'a1' }, session } as any)
})

describe('GET /api/admin/support/sessions/[sessionId]/context', () => {
  it('rejects unauthenticated, missing scope and unknown sessions', async () => {
    for (const status of [401, 403, 404]) {
      vi.mocked(adminChat).mockResolvedValueOnce(deny(status))
      expect((await GET(req(), ctx)).status).toBe(status)
    }
    expect(adminChat).toHaveBeenCalledWith(expect.anything(), 's1', 'customers:read')
    expect(buildOpsContext).not.toHaveBeenCalled()
  })

  it('returns the assembled context', async () => {
    vi.mocked(buildOpsContext).mockResolvedValue({ matchedBy: 'phone' } as any)
    expect(await (await GET(req(), ctx)).json()).toEqual({ matchedBy: 'phone' })
    expect(buildOpsContext).toHaveBeenCalledWith(session)
  })

  it('reports a failure readably', async () => {
    vi.mocked(buildOpsContext).mockRejectedValue(new Error('db'))
    const res = await GET(req(), ctx)
    expect(res.status).toBe(500)
    expect((await res.json()).error).toBeTruthy()
  })
})
