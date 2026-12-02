import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn(), queryMany: vi.fn() }))

import { getAgentOverview } from '@/lib/overviews/agent'
import { queryMany, queryOne } from '@/lib/shared/db'

describe('agent overview spend', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(queryMany).mockResolvedValue([])
    vi.mocked(queryOne).mockImplementation(async (sql: string) => (sql.includes('FROM ai_usage') ? ({ spend: '7.5', prev_spend: '5', calls: '12' } as any) : ({} as any)))
  })

  it('reports the admin agent charges from ai_usage, not provider cost or storefront search', async () => {
    const d = await getAgentOverview({ from: '2026-10-01', to: '2026-10-10' })
    const sql = String(vi.mocked(queryOne).mock.calls.map(c => c[0]).find(q => String(q).includes('FROM ai_usage')))
    expect(sql).toContain('SUM(price_inr)')
    expect(sql).toContain("feature = 'admin_agent'")
    expect(sql).toContain("status <> 'failed'")
    expect(sql).not.toContain('cost_inr')
    for (const c of vi.mocked(queryOne).mock.calls) expect(String(c[0])).not.toContain('ai_queries')
    const k = d.kpis.find(x => x.key === 'spend')!
    expect(k).toMatchObject({ label: 'Agent spend', value: 7.5, sub: '12 calls' })
  })
})
