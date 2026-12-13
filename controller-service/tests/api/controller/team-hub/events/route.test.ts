import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/team-hub', () => ({ subscribeTeamEvents: vi.fn(), touchMember: vi.fn(async () => 'at') }))

import { GET } from '@controller/app/api/(controller)/controller/team-hub/events/route'
import { requireController } from '@/lib/controller-auth/gate'
import { subscribeTeamEvents, touchMember } from '@controller/lib/team-hub'

const req = () => new NextRequest('http://localhost/api/controller/team-hub/events')

describe('GET /api/controller/team-hub/events', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireController).mockResolvedValue({ userId: 'a1' } as any)
  })

  it('is gated on collab:read', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await GET(req())).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'collab:read')
    expect(subscribeTeamEvents).not.toHaveBeenCalled()
  })

  it('streams the member\'s own events as team frames and beats their presence', async () => {
    let push: (e: unknown) => void = () => {}
    const off = vi.fn()
    vi.mocked(subscribeTeamEvents).mockImplementation(async (_id, fn) => {
      push = fn as (e: unknown) => void
      return off
    })
    const res = await GET(req())
    expect(res.headers.get('content-type')).toContain('text/event-stream')
    expect(subscribeTeamEvents).toHaveBeenCalledWith('a1', expect.any(Function))
    expect(touchMember).toHaveBeenCalledWith('a1')
    push({ type: 'channel', channelId: 'c1' })
    const reader = res.body!.getReader()
    const chunk = new TextDecoder().decode((await reader.read()).value)
    expect(JSON.parse(chunk.replace(/^data: /, ''))).toEqual({ kind: 'team', type: 'channel', channelId: 'c1' })
    await reader.cancel()
    expect(off).toHaveBeenCalled()
  })
})
