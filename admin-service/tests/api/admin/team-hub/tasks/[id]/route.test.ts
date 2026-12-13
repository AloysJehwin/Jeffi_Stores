import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/team-hub/tasks', () => ({ updateTask: vi.fn() }))

import { PATCH } from '@admin/app/api/(admin)/admin/team-hub/tasks/[id]/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { updateTask } from '@/lib/team-hub/tasks'
import { TeamHubError } from '@/lib/team-hub/types'

const req = (url: string, init?: { method?: string; body?: unknown }) =>
  new NextRequest(`http://localhost/api/admin/team-hub/${url}`, { method: init?.method ?? 'GET', ...(init?.body !== undefined ? { body: JSON.stringify(init.body), headers: { 'content-type': 'application/json' } } : {}) })
const ctx = { params: Promise.resolve({ id: 'x1' }) }
const denied = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'manager', scopes: ['orders:read'] } as any)
})

const patch = (body: unknown) => PATCH(req('tasks/x1', { method: 'PATCH', body }), ctx)

describe('PATCH team-hub/tasks/[id]', () => {
  it('is gated on team_hub:write', async () => {
    denied(403)
    expect((await patch({ status: 'done' })).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'team_hub:write')
    expect(updateTask).not.toHaveBeenCalled()
  })

  it('400s on a bad status, an empty title and a bad assignee', async () => {
    expect((await patch({ status: 'later' })).status).toBe(400)
    expect((await patch({ title: ' ' })).status).toBe(400)
    expect((await patch({ assigneeId: 'x' })).status).toBe(400)
    expect(updateTask).not.toHaveBeenCalled()
  })

  it('updates and returns the task', async () => {
    vi.mocked(updateTask).mockResolvedValue({ id: 'x1', status: 'done' } as any)
    const res = await patch({ status: 'done', dueAt: null })
    expect(await res.json()).toEqual({ task: { id: 'x1', status: 'done' } })
    expect(updateTask).toHaveBeenCalledWith('a1', 'x1', { status: 'done', dueAt: null })
  })

  it('404s for a task the member can not reach', async () => {
    vi.mocked(updateTask).mockRejectedValue(new TeamHubError(404, 'Task not found'))
    expect((await patch({ status: 'done' })).status).toBe(404)
  })
})
