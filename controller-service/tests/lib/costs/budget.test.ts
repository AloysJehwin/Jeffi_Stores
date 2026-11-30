import { describe, it, expect, vi, afterEach } from 'vitest'
import { AWS_DAILY_CALL_CAP, CallBudgetExceeded, awsDailyCallLimit, callsToday, reserveCall } from '@controller/lib/costs/budget'

const NOW = new Date('2026-11-30T22:15:00Z')
const pool = (rows: any[]) => ({ query: vi.fn(async () => ({ rows })) }) as any

afterEach(() => vi.unstubAllEnvs())

describe('awsDailyCallLimit', () => {
  it('is 10 by default, can be lowered, never raised, and ignores junk', () => {
    expect(AWS_DAILY_CALL_CAP).toBe(10)
    expect(awsDailyCallLimit()).toBe(10)
    vi.stubEnv('COSTS_AWS_DAILY_CALL_LIMIT', '4')
    expect(awsDailyCallLimit()).toBe(4)
    vi.stubEnv('COSTS_AWS_DAILY_CALL_LIMIT', '0')
    expect(awsDailyCallLimit()).toBe(0)
    vi.stubEnv('COSTS_AWS_DAILY_CALL_LIMIT', '50')
    expect(awsDailyCallLimit()).toBe(10)
    for (const v of ['-1', '2.5', 'many']) {
      vi.stubEnv('COSTS_AWS_DAILY_CALL_LIMIT', v)
      expect(awsDailyCallLimit()).toBe(10)
    }
  })
})

describe('reserveCall', () => {
  it('increments today’s UTC count atomically under the cap and returns it', async () => {
    const p = pool([{ calls: 3 }])
    expect(await reserveCall(p, 'aws', 10, NOW)).toBe(3)
    const [sql, params] = p.query.mock.calls[0]
    expect(sql).toMatch(/INSERT INTO platform_cost_api_calls/)
    expect(sql).toMatch(/ON CONFLICT \(source, day\) DO UPDATE SET calls = platform_cost_api_calls\.calls \+ 1/)
    expect(sql).toMatch(/WHERE platform_cost_api_calls\.calls < \$3/)
    expect(params).toEqual(['aws', '2026-11-30', 10])
  })

  it('refuses once the day’s calls are used (no row comes back)', async () => {
    const err = await reserveCall(pool([]), 'aws', 10, NOW).catch(e => e)
    expect(err).toBeInstanceOf(CallBudgetExceeded)
    expect(err.message).toBe('The daily limit of 10 Cost Explorer calls is used up; the next sync can run after midnight UTC')
    expect(err.source).toBe('aws')
    expect(err.limit).toBe(10)
  })

  it('refuses a zero limit without touching the database', async () => {
    const p = pool([{ calls: 1 }])
    await expect(reserveCall(p, 'aws', 0, NOW)).rejects.toBeInstanceOf(CallBudgetExceeded)
    expect(p.query).not.toHaveBeenCalled()
  })
})

describe('callsToday', () => {
  it('reads today’s count, zero when there is no row', async () => {
    const p = pool([{ calls: 7 }])
    expect(await callsToday(p, 'aws', NOW)).toBe(7)
    expect(p.query.mock.calls[0][1]).toEqual(['aws', '2026-11-30'])
    expect(await callsToday(pool([]), 'aws', NOW)).toBe(0)
  })
})
