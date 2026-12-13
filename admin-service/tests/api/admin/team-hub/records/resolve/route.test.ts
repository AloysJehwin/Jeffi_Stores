import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/team-hub/records', () => ({ RECORD_KINDS: ['order', 'invoice', 'product'], resolveRecords: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/team-hub/records/resolve/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { resolveRecords } from '@/lib/team-hub/records'

const req = (url: string, init?: { method?: string; body?: unknown }) =>
  new NextRequest(`http://localhost/api/admin/team-hub/${url}`, { method: init?.method ?? 'GET', ...(init?.body !== undefined ? { body: JSON.stringify(init.body), headers: { 'content-type': 'application/json' } } : {}) })
const U = '11111111-1111-4111-8111-111111111111'
const V = { id: 'a1', role: 'manager', scopes: ['orders:read'] }
const denied = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'manager', scopes: ['orders:read'] } as any)
})

const post = (body: unknown) => POST(req('records/resolve', { method: 'POST', body }))

describe('POST team-hub/records/resolve', () => {
  it('is gated on team_hub:read (401 and 403 pass through)', async () => {
    for (const status of [401, 403]) {
      denied(status)
      expect((await post({ refs: [] })).status).toBe(status)
    }
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'team_hub:read')
    expect(resolveRecords).not.toHaveBeenCalled()
  })

  it('400s on an unknown kind, a bad id and more than 50 refs', async () => {
    expect((await post({ refs: [{ kind: 'nope', id: U }] })).status).toBe(400)
    expect((await post({ refs: [{ kind: 'order', id: 'x' }] })).status).toBe(400)
    expect((await post({ refs: Array.from({ length: 51 }, () => ({ kind: 'order', id: U })) })).status).toBe(400)
    expect(resolveRecords).not.toHaveBeenCalled()
  })

  it('returns the cards for the viewer from the session', async () => {
    vi.mocked(resolveRecords).mockResolvedValue([{ kind: 'order', id: U, access: 'denied' }] as any)
    const res = await post({ refs: [{ kind: 'order', id: U }] })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ cards: [{ kind: 'order', id: U, access: 'denied' }] })
    expect(resolveRecords).toHaveBeenCalledWith(V, [{ kind: 'order', id: U }])
  })
})
