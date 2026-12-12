import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/queries', () => ({ getInsightsSeries: vi.fn() }))
vi.mock('@/lib/i18n/api-text', () => ({ adminApi: vi.fn(async (k: string) => k) }))

import { GET } from '@admin/app/api/(admin)/admin/team-hub/insights/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { getInsightsSeries } from '@/lib/queries'

const req = (qs = '') => new NextRequest(`http://localhost/api/admin/team-hub/insights${qs}`)

describe('GET /api/admin/team-hub/insights', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as any)
  })

  it('is gated on team_hub:read', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await GET(req())).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'team_hub:read')
    expect(getInsightsSeries).not.toHaveBeenCalled()
  })

  it('returns messages per day from team_messages, leaving deleted ones out', async () => {
    vi.mocked(getInsightsSeries).mockResolvedValue({ days: [] } as any)
    const res = await GET(req('?weeks=13'))
    expect(await res.json()).toEqual({ series: { days: [] } })
    expect(getInsightsSeries).toHaveBeenCalledWith(expect.objectContaining({ table: 'team_messages', where: 'tm.deleted_at IS NULL', weeks: 13 }))
  })

  it('400s on a bad filter', async () => {
    expect((await GET(req('?filter=urgent'))).status).toBe(400)
  })

  it('500s when the query fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(getInsightsSeries).mockRejectedValue(new Error('db'))
    expect((await GET(req())).status).toBe(500)
  })
})
