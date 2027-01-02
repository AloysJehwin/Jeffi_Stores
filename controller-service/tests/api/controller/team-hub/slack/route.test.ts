import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/slack/connection', () => ({ sendToSlack: vi.fn(async () => ({ channel: 'C1', link: null })), slackChannels: vi.fn(async () => [{ id: 'C1', name: 'team', private: false }]), slackStatus: vi.fn() }))

import { GET, POST } from '@controller/app/api/(controller)/controller/team-hub/slack/route'
import { requireController } from '@/lib/controller-auth/gate'
import { sendToSlack, slackChannels, slackStatus } from '@controller/lib/slack/connection'

const me = { userId: 'u1', email: 'a@example.com', role: 'viewer' } as any
const post = (body: unknown) => POST(new NextRequest('http://localhost/api/controller/team-hub/slack', { method: 'POST', body: JSON.stringify(body) }))
const get = () => GET(new NextRequest('http://localhost/api/controller/team-hub/slack'))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue(me)
})

describe('team-hub/slack', () => {
  it('lists the channels once Slack is connected', async () => {
    vi.mocked(slackStatus).mockResolvedValueOnce({ connected: false } as any)
    expect(await (await get()).json()).toEqual({ status: { connected: false }, channels: [] })
    expect(slackChannels).not.toHaveBeenCalled()
    vi.mocked(slackStatus).mockResolvedValueOnce({ connected: true } as any)
    expect((await (await get()).json()).channels).toHaveLength(1)
    expect(requireController).toHaveBeenLastCalledWith(expect.anything(), 'collab:read')
  })

  it('sends a page of the controller, with collab:write', async () => {
    const page = { channelId: 'C0000001', title: 'Execution', path: '/workflows/executions/e1', details: [{ heading: 'Runs', columns: ['Contact'], rows: [['Ravi']], facts: [['Failed', '1']] }] }
    expect((await post(page)).status).toBe(200)
    expect(requireController).toHaveBeenLastCalledWith(expect.anything(), 'collab:write')
    expect(sendToSlack).toHaveBeenCalledWith(me, page, expect.anything())
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await post(page)).status).toBe(403)
  })

  it("400s on another site's address, a missing title or a page that is too much", async () => {
    for (const bad of [{ title: 'x', path: '//evil.example' }, { title: 'x', path: 'https://evil.example' }, { title: 'x', path: '/\\evil.example' }, { title: ' ', path: '/' }, { title: 'x', path: '/', details: [{ rows: Array.from({ length: 31 }, () => ['a']) }] }]) expect((await post(bad)).status).toBe(400)
    expect(sendToSlack).not.toHaveBeenCalled()
  })
})
