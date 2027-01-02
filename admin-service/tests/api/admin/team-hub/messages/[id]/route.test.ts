import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/team-hub/messages', () => ({ editMessage: vi.fn(), deleteMessage: vi.fn() }))

import { PATCH, DELETE } from '@admin/app/api/(admin)/admin/team-hub/messages/[id]/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { editMessage, deleteMessage } from '@/lib/team-hub/messages'

const req = (url: string, init?: { method?: string; body?: unknown }) =>
  new NextRequest(`http://localhost/api/admin/team-hub/${url}`, { method: init?.method ?? 'GET', ...(init?.body !== undefined ? { body: JSON.stringify(init.body), headers: { 'content-type': 'application/json' } } : {}) })
const ctx = { params: Promise.resolve({ id: 'c1' }) }
const U = '11111111-1111-4111-8111-111111111111'

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'manager', scopes: [] } as any)
})

describe('team-hub/messages/[id]', () => {
  it('PATCH is gated on team_hub:write', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    const res = await PATCH(req('messages/c1', { method: 'PATCH', body: { body: 'x' } }), ctx)
    expect(res.status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'team_hub:write')
    expect(editMessage).not.toHaveBeenCalled()
  })

  it('DELETE is gated on team_hub:write', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    const res = await DELETE(req('messages/c1', { method: 'DELETE' }), ctx)
    expect(res.status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'team_hub:write')
    expect(deleteMessage).not.toHaveBeenCalled()
  })

  it('edits a message', async () => {
    vi.mocked(editMessage).mockResolvedValue({ id: 'c1', body: 'x' } as any)
    const res = await PATCH(req('messages/c1', { method: 'PATCH', body: { body: 'x' } }), ctx)
    expect(await res.json()).toEqual({ message: { id: 'c1', body: 'x' } })
    expect(editMessage).toHaveBeenCalledWith('a1', 'c1', 'x')
  })

  it('403s when the message is not theirs', async () => {
    const { TeamHubError } = await import('@/lib/team-hub/types')
    vi.mocked(deleteMessage).mockRejectedValue(new TeamHubError(403, 'You can only delete your own messages'))
    expect((await DELETE(req('messages/c1', { method: 'DELETE' }), ctx)).status).toBe(403)
  })

  it('deletes a message', async () => {
    expect((await DELETE(req('messages/c1', { method: 'DELETE' }), ctx)).status).toBe(200)
    expect(deleteMessage).toHaveBeenCalledWith('a1', 'c1', undefined, false)
  })
})
