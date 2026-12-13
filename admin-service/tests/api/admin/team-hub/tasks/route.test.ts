import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/team-hub/tasks', () => ({ createTask: vi.fn(), listTasks: vi.fn() }))
vi.mock('@/lib/team-hub/records', () => ({ RECORD_KINDS: ['order', 'invoice', 'product'] }))

import { GET, POST } from '@admin/app/api/(admin)/admin/team-hub/tasks/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { createTask, listTasks } from '@/lib/team-hub/tasks'
import { TeamHubError } from '@/lib/team-hub/types'

const req = (url: string, init?: { method?: string; body?: unknown }) =>
  new NextRequest(`http://localhost/api/admin/team-hub/${url}`, { method: init?.method ?? 'GET', ...(init?.body !== undefined ? { body: JSON.stringify(init.body), headers: { 'content-type': 'application/json' } } : {}) })
const U = '11111111-1111-4111-8111-111111111111'
const V = { id: 'a1', role: 'manager', scopes: ['orders:read'] }
const denied = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'manager', scopes: ['orders:read'] } as any)
})

const post = (body: unknown) => POST(req('tasks', { method: 'POST', body }))
const input = { channelId: U, title: 'Call them', assigneeId: U }

describe('team-hub/tasks', () => {
  it('GET is gated on team_hub:read and POST on team_hub:write', async () => {
    denied(401)
    expect((await GET(req('tasks'))).status).toBe(401)
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'team_hub:read')
    denied(403)
    expect((await post(input)).status).toBe(403)
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'team_hub:write')
    expect(listTasks).not.toHaveBeenCalled()
    expect(createTask).not.toHaveBeenCalled()
  })

  it('GET lists open tasks by default and honours mine, channel and status', async () => {
    vi.mocked(listTasks).mockResolvedValue([])
    await GET(req('tasks'))
    expect(listTasks).toHaveBeenLastCalledWith('a1', { channelId: undefined, mine: false, status: 'open' })
    await GET(req(`tasks?channel=${U}&mine=1&status=all`))
    expect(listTasks).toHaveBeenLastCalledWith('a1', { channelId: U, mine: true, status: 'all' })
  })

  it('GET 400s on a bad status', async () => {
    expect((await GET(req('tasks?status=zzz'))).status).toBe(400)
  })

  it('POST 400s on a missing title, a bad assignee, a long note and a bad date', async () => {
    expect((await post({ ...input, title: '  ' })).status).toBe(400)
    expect((await post({ ...input, assigneeId: 'x' })).status).toBe(400)
    expect((await post({ ...input, notes: 'x'.repeat(2001) })).status).toBe(400)
    expect((await post({ ...input, dueAt: 'tomorrow' })).status).toBe(400)
    expect(createTask).not.toHaveBeenCalled()
  })

  it('POST creates (201) with the viewer', async () => {
    vi.mocked(createTask).mockResolvedValue({ id: 't1' } as any)
    const res = await post({ ...input, dueAt: '2026-12-20T10:00:00.000Z', record: { kind: 'order', id: U } })
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ task: { id: 't1' } })
    expect(createTask).toHaveBeenCalledWith('a1', expect.objectContaining({ ...input, viewer: V, record: { kind: 'order', id: U } }))
  })

  it('POST passes a lib error through', async () => {
    vi.mocked(createTask).mockRejectedValue(new TeamHubError(400, 'The assignee must be in this channel'))
    expect((await post(input)).status).toBe(400)
  })
})
