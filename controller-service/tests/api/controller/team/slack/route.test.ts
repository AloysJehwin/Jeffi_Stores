import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/slack/connection', () => ({ connectSlack: vi.fn(async () => ({ connected: true })), disconnectSlack: vi.fn(async () => ({ connected: false })), setSlackChannel: vi.fn(async () => ({ connected: true })), slackStatus: vi.fn(async () => ({ connected: false })) }))

import { DELETE, GET, PUT } from '@controller/app/api/(controller)/controller/team/slack/route'
import { requireController } from '@/lib/controller-auth/gate'
import { connectSlack, disconnectSlack, setSlackChannel } from '@controller/lib/slack/connection'
import { TeamError } from '@controller/lib/team-access/errors'

const me = { userId: 'u1', email: 'a@example.com', role: 'administrator' } as any
const req = (method = 'GET', body?: unknown) => new NextRequest('http://localhost/api/controller/team/slack', { method, ...(body ? { body: JSON.stringify(body) } : {}) })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue(me)
})

describe('team/slack', () => {
  it('reads with team:read and changes with team:write only', async () => {
    expect(await (await GET(req())).json()).toEqual({ connected: false })
    expect(requireController).toHaveBeenLastCalledWith(expect.anything(), 'team:read')
    await DELETE(req('DELETE'))
    expect(requireController).toHaveBeenLastCalledWith(expect.anything(), 'team:write')
    expect(disconnectSlack).toHaveBeenCalledTimes(1)
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await PUT(req('PUT', { token: 'x' }))).status).toBe(403)
    expect(connectSlack).not.toHaveBeenCalled()
  })

  it('PUT connects with a token, or sets the usual channel', async () => {
    await PUT(req('PUT', { token: 'xoxb-1' }))
    expect(connectSlack).toHaveBeenCalledWith(me, 'xoxb-1', expect.anything())
    await PUT(req('PUT', { channelId: 'C1' }))
    expect(setSlackChannel).toHaveBeenCalledWith(me, 'C1', expect.anything())
  })

  it("gives Slack's refusal in plain words", async () => {
    vi.mocked(connectSlack).mockRejectedValue(new TeamError(400, 'Slack does not accept this token.'))
    const res = await PUT(req('PUT', { token: 'xoxb-1' }))
    expect([res.status, await res.json()]).toEqual([400, { error: 'Slack does not accept this token.' }])
  })
})
