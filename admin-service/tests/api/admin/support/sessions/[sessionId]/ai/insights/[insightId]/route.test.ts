import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/support/http', () => ({ adminChat: vi.fn(), agentRef: vi.fn() }))
vi.mock('@/lib/support/admin', () => ({ agentReply: vi.fn() }))
vi.mock('@/lib/support/wa-ai/insights', () => ({ claimInsight: vi.fn(), getInsight: vi.fn(), updateInsight: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/support/sessions/[sessionId]/ai/insights/[insightId]/route'
import { adminChat, agentRef } from '@/lib/support/http'
import { agentReply } from '@/lib/support/admin'
import { claimInsight, getInsight, updateInsight } from '@/lib/support/wa-ai/insights'

const ctx = { params: Promise.resolve({ sessionId: 's1', insightId: 'i1' }) }
const req = (body: unknown) => new NextRequest('http://localhost/api/admin/support/sessions/s1/ai/insights/i1', { method: 'POST', body: JSON.stringify(body) })
const deny = (status: number) => NextResponse.json({ error: 'no' }, { status })
const session = { id: 's1', status: 'open' }
const me = { adminId: 'a1', name: 'Agent', lang: 'en' }
const insight = (extra: object = {}) => ({ id: 'i1', sessionId: 's1', status: 'ready', reply: 'Sure, 2 in stock', ...extra })

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(adminChat).mockResolvedValue({ admin: { adminId: 'a1' }, session } as any)
  vi.mocked(agentRef).mockResolvedValue(me as any)
  vi.mocked(getInsight).mockResolvedValue(insight() as any)
  vi.mocked(claimInsight).mockResolvedValue({ id: 'i1', status: 'sent' } as any)
  vi.mocked(agentReply).mockResolvedValue({ id: 'm1' } as any)
})

describe('POST /api/admin/support/sessions/[sessionId]/ai/insights/[insightId]', () => {
  it('rejects unauthenticated and missing customers:write', async () => {
    vi.mocked(adminChat).mockResolvedValueOnce(deny(401))
    expect((await POST(req({ action: 'send' }), ctx)).status).toBe(401)
    vi.mocked(adminChat).mockResolvedValueOnce(deny(403))
    expect((await POST(req({ action: 'send' }), ctx)).status).toBe(403)
    expect(adminChat).toHaveBeenCalledWith(expect.anything(), 's1', 'customers:write')
    expect(agentReply).not.toHaveBeenCalled()
  })

  it('rejects an unknown action', async () => {
    expect((await POST(req({ action: 'nope' }), ctx)).status).toBe(400)
  })

  it('404s an unknown insight or one from another chat', async () => {
    vi.mocked(getInsight).mockResolvedValueOnce(null as any)
    expect((await POST(req({ action: 'send' }), ctx)).status).toBe(404)
    vi.mocked(getInsight).mockResolvedValueOnce(insight({ sessionId: 's2' }) as any)
    expect((await POST(req({ action: 'dismiss' }), ctx)).status).toBe(404)
  })

  it('dismisses the card', async () => {
    vi.mocked(updateInsight).mockResolvedValue({ id: 'i1', status: 'dismissed' } as any)
    const res = await POST(req({ action: 'dismiss' }), ctx)
    expect(await res.json()).toEqual({ insight: { id: 'i1', status: 'dismissed' } })
    expect(updateInsight).toHaveBeenCalledWith('i1', { status: 'dismissed' })
    expect(agentReply).not.toHaveBeenCalled()
  })

  it('409s a closed chat and an already sent reply, 400s an empty one', async () => {
    vi.mocked(adminChat).mockResolvedValueOnce({ admin: { adminId: 'a1' }, session: { ...session, status: 'closed' } } as any)
    expect((await POST(req({ action: 'send' }), ctx)).status).toBe(409)
    vi.mocked(getInsight).mockResolvedValueOnce(insight({ status: 'sent' }) as any)
    expect((await POST(req({ action: 'send' }), ctx)).status).toBe(409)
    vi.mocked(getInsight).mockResolvedValueOnce(insight({ reply: '' }) as any)
    expect((await POST(req({ action: 'send' }), ctx)).status).toBe(400)
    expect(agentReply).not.toHaveBeenCalled()
  })

  it('409s when another click claimed the reply first', async () => {
    vi.mocked(claimInsight).mockResolvedValue(null as any)
    expect((await POST(req({ action: 'send' }), ctx)).status).toBe(409)
    expect(agentReply).not.toHaveBeenCalled()
  })

  it('sends the suggested reply as the agent', async () => {
    const res = await POST(req({ action: 'send' }), ctx)
    expect(await res.json()).toEqual({ insight: { id: 'i1', status: 'sent' }, message: { id: 'm1' } })
    expect(claimInsight).toHaveBeenCalledWith('i1', ['ready', 'failed', 'pending', 'dismissed'], 'sent')
    expect(agentReply).toHaveBeenCalledWith(session, me, { text: 'Sure, 2 in stock', attachments: [] })
  })

  it('sends the edited text instead when given', async () => {
    await POST(req({ action: 'send', text: '  Yes, 3 left ' }), ctx)
    expect(agentReply).toHaveBeenCalledWith(session, me, { text: 'Yes, 3 left', attachments: [] })
  })

  it('restores the status when sending fails', async () => {
    vi.mocked(agentReply).mockRejectedValue(new Error('wa down'))
    expect((await POST(req({ action: 'send' }), ctx)).status).toBe(500)
    expect(updateInsight).toHaveBeenCalledWith('i1', { status: 'ready' })
  })
})
