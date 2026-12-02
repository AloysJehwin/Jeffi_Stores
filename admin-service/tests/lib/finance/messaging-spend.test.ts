import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/billing/message-pricing', () => ({ loadMessagePricing: vi.fn().mockResolvedValue({}) }))
vi.mock('@/lib/shared/messaging/pricing', () => ({ estimateFor: (c: string) => ({ sms: 0.7, whatsapp: 1.1, email: 0.2 })[c] ?? 0 }))

import { getMessagingOverview } from '@/lib/finance/messaging-spend'
import { queryMany, queryOne } from '@/lib/shared/db'

describe('finance messaging spend', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(queryOne).mockResolvedValue(null as any)
    vi.mocked(queryMany).mockResolvedValue([])
  })

  it('values unpriced sends at the live charged price, bound as parameters', async () => {
    await getMessagingOverview({ from: '2026-10-01', to: '2026-10-10' })
    const calls = [...vi.mocked(queryOne).mock.calls, ...vi.mocked(queryMany).mock.calls]
    expect(calls.length).toBeGreaterThan(0)
    for (const [sql, params] of calls as [string, unknown[]][]) {
      expect(sql).not.toMatch(/\b0\.7\b|\b1\.1\b|\b0\.2\b/)
      if (sql.includes('FROM message_logs')) expect(params.slice(2, 4)).toEqual([0.7, 1.1])
      else expect(params[2]).toBe(0.2)
    }
  })
})
