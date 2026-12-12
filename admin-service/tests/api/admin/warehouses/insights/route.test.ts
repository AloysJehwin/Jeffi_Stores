import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/queries', () => ({ getInsightsSeries: vi.fn() }))
vi.mock('@/lib/insights/series', () => ({ parseInsightsQuery: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/warehouses/insights/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { getInsightsSeries } from '@/lib/queries'
import { parseInsightsQuery } from '@/lib/insights/series'
import { admin, denied, req } from '../_helpers'

const gate = vi.mocked(requireAdminScope)

describe('GET /api/admin/warehouses/insights', () => {
  beforeEach(() => vi.clearAllMocks())

  it('401 / 403 from the gate', async () => {
    gate.mockResolvedValue(denied.unauthorized())
    expect((await GET(req('GET'))).status).toBe(401)
    gate.mockResolvedValue(denied.forbidden())
    expect((await GET(req('GET'))).status).toBe(403)
  })
  it('400 on a bad query', async () => {
    gate.mockResolvedValue(admin)
    vi.mocked(parseInsightsQuery).mockReturnValue({ ok: false, error: 'bad' } as never)
    expect((await GET(req('GET'))).status).toBe(400)
  })
  it('returns auto and manual series over orders', async () => {
    gate.mockResolvedValue(admin)
    vi.mocked(parseInsightsQuery).mockReturnValue({ ok: true, weeks: 26, filter: undefined } as never)
    vi.mocked(getInsightsSeries).mockResolvedValue({ weeks: [] } as never)
    const res = await GET(req('GET'))
    expect(res.status).toBe(200)
    const spec = vi.mocked(getInsightsSeries).mock.calls[0][0]
    expect(spec.table).toBe('orders')
    expect(spec.series?.map(s => s.key)).toEqual(['auto', 'manual'])
  })
  it('500 on a failure', async () => {
    gate.mockResolvedValue(admin)
    vi.mocked(parseInsightsQuery).mockReturnValue({ ok: true, weeks: 26 } as never)
    vi.mocked(getInsightsSeries).mockRejectedValue(new Error('x'))
    expect((await GET(req('GET'))).status).toBe(500)
  })
})
