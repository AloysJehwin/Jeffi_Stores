import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/social/owner', () => ({ socialOwner: vi.fn() }))
vi.mock('@/lib/social/recurring', () => ({ listRecurringRuns: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/social/recurring/[id]/runs/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { socialOwner } from '@/lib/social/owner'
import { listRecurringRuns } from '@/lib/social/recurring'

const req = () => new NextRequest('http://localhost/api/admin/social/recurring/r1/runs')
const ctx = { params: Promise.resolve({ id: 'r1' }) }

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as any)
  vi.mocked(socialOwner).mockResolvedValue('t1')
})

describe('GET /api/admin/social/recurring/[id]/runs', () => {
  it('passes a refusal through', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await GET(req(), ctx)).status).toBe(403)
  })

  it('returns the runs', async () => {
    vi.mocked(listRecurringRuns).mockResolvedValue([{ id: 'u1' }] as any)
    expect(await (await GET(req(), ctx)).json()).toEqual({ runs: [{ id: 'u1' }] })
    expect(listRecurringRuns).toHaveBeenCalledWith('t1', 'r1')
  })

  it('404 for a rule that is not the owner\'s', async () => {
    vi.mocked(listRecurringRuns).mockResolvedValue(null)
    expect((await GET(req(), ctx)).status).toBe(404)
  })
})
