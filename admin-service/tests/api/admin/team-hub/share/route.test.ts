import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/team-hub/share', () => ({ shareRecord: vi.fn(), shareLink: vi.fn() }))
vi.mock('@/lib/team-hub/records', () => ({ RECORD_KINDS: ['order', 'invoice', 'product'] }))

import { POST } from '@admin/app/api/(admin)/admin/team-hub/share/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { shareLink, shareRecord } from '@/lib/team-hub/share'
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

const post = (body: unknown) => POST(req('share', { method: 'POST', body }))
const record = { kind: 'order', id: U }

describe('POST team-hub/share', () => {
  it('is gated on team_hub:write', async () => {
    denied(403)
    expect((await post({ record, channelId: U })).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'team_hub:write')
    expect(shareRecord).not.toHaveBeenCalled()
  })

  it('400s unless exactly one target is given, and on a bad record or long note', async () => {
    expect((await post({ record })).status).toBe(400)
    expect((await post({ record, channelId: U, adminId: U })).status).toBe(400)
    expect((await post({ record: { kind: 'nope', id: U }, channelId: U })).status).toBe(400)
    expect((await post({ record, channelId: U, note: 'x'.repeat(1001) })).status).toBe(400)
    expect(shareRecord).not.toHaveBeenCalled()
  })

  it('shares to a channel (201) as the session viewer', async () => {
    vi.mocked(shareRecord).mockResolvedValue({ channelId: U, message: { id: 'm1' } } as any)
    const res = await post({ record, channelId: U, note: 'look' })
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ channelId: U, message: { id: 'm1' } })
    expect(shareRecord).toHaveBeenCalledWith('a1', V, { record, channelId: U, note: 'look' })
  })

  it('passes a 403 from the lib through', async () => {
    vi.mocked(shareRecord).mockRejectedValue(new TeamHubError(403, "You can't share that record"))
    expect((await post({ record, adminId: U })).status).toBe(403)
  })

  it('shares a link (201)', async () => {
    vi.mocked(shareLink).mockResolvedValue({ channelId: U, message: { id: 'm2' } } as any)
    const link = { url: 'https://admin.example.com/admin/orders?status=paid', title: 'Orders' }
    const res = await post({ link, adminId: U })
    expect(res.status).toBe(201)
    expect(shareLink).toHaveBeenCalledWith('a1', { link, adminId: U })
    expect(shareRecord).not.toHaveBeenCalled()
  })

  it('400s on both record and link, neither, or a non-http url', async () => {
    const link = { url: 'https://x.test/a' }
    expect((await post({ record, link, channelId: U })).status).toBe(400)
    expect((await post({ channelId: U })).status).toBe(400)
    expect((await post({ link: { url: 'javascript:alert(1)' }, channelId: U })).status).toBe(400)
    expect((await post({ link: { url: 'ftp://x.test/a' }, channelId: U })).status).toBe(400)
    expect(shareLink).not.toHaveBeenCalled()
  })
})
