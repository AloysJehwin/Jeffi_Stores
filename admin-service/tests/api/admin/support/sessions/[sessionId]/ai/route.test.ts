import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/support/http', () => ({ adminChat: vi.fn(), agentRef: vi.fn() }))
vi.mock('@/lib/support/wa-ai/insights', () => ({ listInsights: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/support/sessions/[sessionId]/ai/route'
import { adminChat } from '@/lib/support/http'
import { listInsights } from '@/lib/support/wa-ai/insights'

const ctx = { params: Promise.resolve({ sessionId: 's1' }) }
const req = () => new NextRequest('http://localhost/api/admin/support/sessions/s1/ai')
const deny = (status: number) => NextResponse.json({ error: 'no' }, { status })

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(adminChat).mockResolvedValue({ admin: { adminId: 'a1' }, session: { id: 's1', ai_summary: null, ai_summary_at: null } } as any)
  vi.mocked(listInsights).mockResolvedValue([{ id: 'i1' }] as any)
})

describe('GET /api/admin/support/sessions/[sessionId]/ai', () => {
  it('rejects unauthenticated and missing scope', async () => {
    vi.mocked(adminChat).mockResolvedValueOnce(deny(401))
    expect((await GET(req(), ctx)).status).toBe(401)
    vi.mocked(adminChat).mockResolvedValueOnce(deny(403))
    expect((await GET(req(), ctx)).status).toBe(403)
    expect(adminChat).toHaveBeenCalledWith(expect.anything(), 's1', 'customers:read', { passive: true })
    expect(listInsights).not.toHaveBeenCalled()
  })

  it('returns the latest insights and no summary yet', async () => {
    const res = await GET(req(), ctx)
    expect(await res.json()).toEqual({ insights: [{ id: 'i1' }], summary: null })
    expect(listInsights).toHaveBeenCalledWith('s1', 20)
  })

  it('returns the summary when there is one', async () => {
    vi.mocked(adminChat).mockResolvedValue({ admin: {}, session: { id: 's1', ai_summary: '- wants a hammer', ai_summary_at: '2026-12-01T10:00:00Z' } } as any)
    const body = await (await GET(req(), ctx)).json()
    expect(body.summary).toEqual({ text: '- wants a hammer', at: '2026-12-01T10:00:00.000Z' })
  })

  it('answers 500 when the lookup fails', async () => {
    vi.mocked(listInsights).mockRejectedValue(new Error('db'))
    expect((await GET(req(), ctx)).status).toBe(500)
  })
})
