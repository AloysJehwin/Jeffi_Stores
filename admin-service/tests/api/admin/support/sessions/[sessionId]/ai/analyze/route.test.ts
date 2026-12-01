import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/support/http', () => ({ adminChat: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn() }))
vi.mock('@/lib/support/wa-ai/analyze', () => ({ analyzeMessage: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/support/sessions/[sessionId]/ai/analyze/route'
import { adminChat } from '@/lib/support/http'
import { queryOne } from '@/lib/shared/db'
import { analyzeMessage } from '@/lib/support/wa-ai/analyze'

const ctx = { params: Promise.resolve({ sessionId: 's1' }) }
const ID = '3f2b8f0e-5a41-4c43-9d1b-0a9d3f6b7c10'
const req = (body?: unknown) => new NextRequest('http://localhost/api/admin/support/sessions/s1/ai/analyze', { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) })
const deny = (status: number) => NextResponse.json({ error: 'no' }, { status })

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(adminChat).mockResolvedValue({ admin: { adminId: 'a1' }, session: { id: 's1' } } as any)
  vi.mocked(analyzeMessage).mockResolvedValue({ id: 'i1' } as any)
})

describe('POST /api/admin/support/sessions/[sessionId]/ai/analyze', () => {
  it('rejects unauthenticated and missing customers:write', async () => {
    vi.mocked(adminChat).mockResolvedValueOnce(deny(401))
    expect((await POST(req({}), ctx)).status).toBe(401)
    vi.mocked(adminChat).mockResolvedValueOnce(deny(403))
    expect((await POST(req({}), ctx)).status).toBe(403)
    expect(adminChat).toHaveBeenCalledWith(expect.anything(), 's1', 'customers:write')
    expect(analyzeMessage).not.toHaveBeenCalled()
  })

  it('rejects a messageId that is not a uuid', async () => {
    expect((await POST(req({ messageId: 'x' }), ctx)).status).toBe(400)
  })

  it('reads the given message', async () => {
    const res = await POST(req({ messageId: ID }), ctx)
    expect(await res.json()).toEqual({ insight: { id: 'i1' } })
    expect(analyzeMessage).toHaveBeenCalledWith('s1', ID)
    expect(queryOne).not.toHaveBeenCalled()
  })

  it('defaults to the latest customer message', async () => {
    vi.mocked(queryOne).mockResolvedValue({ id: 'm9' } as any)
    await POST(req({}), ctx)
    expect(queryOne).toHaveBeenCalledWith(expect.stringContaining("sender = 'customer'"), ['s1'])
    expect(analyzeMessage).toHaveBeenCalledWith('s1', 'm9')
  })

  it('404s when there is no customer message or the message is unknown', async () => {
    vi.mocked(queryOne).mockResolvedValue(null as any)
    expect((await POST(req({}), ctx)).status).toBe(404)
    expect(analyzeMessage).not.toHaveBeenCalled()
    vi.mocked(analyzeMessage).mockResolvedValue(null as any)
    expect((await POST(req({ messageId: ID }), ctx)).status).toBe(404)
  })

  it('reports a failure readably', async () => {
    vi.mocked(analyzeMessage).mockRejectedValue(new Error('gateway'))
    expect((await POST(req({ messageId: ID }), ctx)).status).toBe(500)
  })
})
