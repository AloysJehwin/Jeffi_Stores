import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/support/http', () => ({ adminChat: vi.fn() }))
vi.mock('@/lib/support/wa-ai/summary', () => ({ summarizeSession: vi.fn() }))
vi.mock('@/lib/support/wa-ai/errors', () => ({ aiErrorMessage: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/support/sessions/[sessionId]/ai/summary/route'
import { adminChat } from '@/lib/support/http'
import { summarizeSession } from '@/lib/support/wa-ai/summary'
import { aiErrorMessage } from '@/lib/support/wa-ai/errors'

const ctx = { params: Promise.resolve({ sessionId: 's1' }) }
const req = () => new NextRequest('http://localhost/api/admin/support/sessions/s1/ai/summary', { method: 'POST' })
const deny = (status: number) => NextResponse.json({ error: 'no' }, { status })

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(adminChat).mockResolvedValue({ admin: { adminId: 'a1' }, session: { id: 's1' } } as any)
})

describe('POST /api/admin/support/sessions/[sessionId]/ai/summary', () => {
  it('rejects unauthenticated and missing customers:write', async () => {
    vi.mocked(adminChat).mockResolvedValueOnce(deny(401))
    expect((await POST(req(), ctx)).status).toBe(401)
    vi.mocked(adminChat).mockResolvedValueOnce(deny(403))
    expect((await POST(req(), ctx)).status).toBe(403)
    expect(adminChat).toHaveBeenCalledWith(expect.anything(), 's1', 'customers:write')
    expect(summarizeSession).not.toHaveBeenCalled()
  })

  it('returns the new summary', async () => {
    vi.mocked(summarizeSession).mockResolvedValue({ text: '- wants a hammer' } as any)
    expect(await (await POST(req(), ctx)).json()).toEqual({ summary: { text: '- wants a hammer' } })
    expect(summarizeSession).toHaveBeenCalledWith('s1')
  })

  it('reports an AI failure with 502 and its readable message', async () => {
    vi.mocked(summarizeSession).mockRejectedValue(new Error('gateway'))
    vi.mocked(aiErrorMessage).mockReturnValue('AI is unavailable')
    const res = await POST(req(), ctx)
    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: 'AI is unavailable' })
  })
})
