// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn(), notify: vi.fn(), lag: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))
vi.mock('@controller/lib/outreach/workflows/engine/cron', () => ({ oldestOverdueSeconds: h.lag }))
vi.mock('@/lib/shared/admin-notify', () => ({ createAdminNotification: h.notify }))

import { ROLLUP_SQL, daysToRoll, getInsights, istDay, rollupStats, shouldAlert } from '@controller/lib/outreach/workflows/insights'

beforeEach(() => {
  vi.clearAllMocks()
  h.lag.mockResolvedValue(0)
  h.notify.mockResolvedValue(undefined)
  vi.spyOn(console, 'log').mockImplementation(() => {})
})

describe('days', () => {
  it('uses the Asia/Kolkata day', () => {
    expect(istDay(new Date('2026-12-03T19:00:00Z'))).toBe('2026-12-04')
    expect(istDay(new Date('2026-12-03T17:00:00Z'))).toBe('2026-12-03')
  })
  it('rolls today and yesterday, plus the days since the last rollup, at most 7 back', () => {
    expect(daysToRoll('2026-12-04', '2026-12-04')).toEqual(['2026-12-03', '2026-12-04'])
    expect(daysToRoll('2026-12-04', '2026-12-01')).toEqual(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'])
    expect(daysToRoll('2026-12-04', '2026-10-01')).toHaveLength(8)
    expect(daysToRoll('2026-12-04', null)[0]).toBe('2026-11-27')
  })
})

describe('ROLLUP_SQL', () => {
  it('is one upsert per day that never lowers a past day', () => {
    expect(ROLLUP_SQL).toContain('INSERT INTO workflow_stats_daily')
    expect(ROLLUP_SQL).toContain('ON CONFLICT (workflow_id, day) DO UPDATE')
    expect(ROLLUP_SQL).toContain('percentile_cont(0.5)')
    expect(ROLLUP_SQL).toContain('percentile_cont(0.95)')
    expect(ROLLUP_SQL).toContain("'Asia/Kolkata'")
    expect(ROLLUP_SQL).toContain('NOT r.is_test')
    expect(ROLLUP_SQL).toContain('WHERE EXCLUDED.started >= workflow_stats_daily.started')
    expect(ROLLUP_SQL).not.toMatch(/DELETE/i)
  })
})

describe('shouldAlert', () => {
  it('needs 20 runs today and a rate at least double the 7-day rate', () => {
    expect(shouldAlert({ todayStarted: 19, todayFailed: 19, priorStarted: 100, priorFailed: 1 })).toBe(false)
    expect(shouldAlert({ todayStarted: 20, todayFailed: 4, priorStarted: 100, priorFailed: 10 })).toBe(true)
    expect(shouldAlert({ todayStarted: 20, todayFailed: 3, priorStarted: 100, priorFailed: 10 })).toBe(false)
    expect(shouldAlert({ todayStarted: 20, todayFailed: 1, priorStarted: 0, priorFailed: 0 })).toBe(true)
    expect(shouldAlert({ todayStarted: 50, todayFailed: 0, priorStarted: 0, priorFailed: 0 })).toBe(false)
  })
})

describe('rollupStats', () => {
  const now = new Date('2026-12-04T06:00:00Z')
  const spike = { workflow_id: 'w1', name: 'Win-back', today_started: 40, today_failed: 20, prior_started: 200, prior_failed: 10 }
  function wire(seen: boolean) {
    h.query.mockImplementation(async (sql: string) => {
      if (sql.includes('max(day)')) return { rows: [{ day: '2026-12-04' }] }
      if (sql.includes('INSERT INTO workflow_stats_daily')) return { rows: [], rowCount: 2 }
      if (sql.includes('workflow_stats_daily t')) return { rows: [spike] }
      if (sql.includes('FROM admin_notifications')) return { rows: [], rowCount: seen ? 1 : 0 }
      return { rows: [{ n: 0 }], rowCount: 0 }
    })
  }
  it('rolls each day once and raises one bell for a spike', async () => {
    wire(false)
    const r = await rollupStats(now)
    expect(r).toMatchObject({ days: ['2026-12-03', '2026-12-04'], rows: 4, alerts: 1 })
    expect(h.query.mock.calls.filter(c => String(c[0]).includes('INSERT INTO workflow_stats_daily')).map(c => c[1])).toEqual([['2026-12-03'], ['2026-12-04']])
    expect(h.notify).toHaveBeenCalledWith(expect.objectContaining({ type: 'workflow_failure_spike', entityId: 'w1:2026-12-04' }))
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining('"event":"workflow_insights"'))
  })
  it('does not alert twice for the same workflow and day', async () => {
    wire(true)
    expect((await rollupStats(now)).alerts).toBe(0)
    expect(h.notify).not.toHaveBeenCalled()
  })
})

describe('getInsights', () => {
  it('zero-fills the series so a workflow whose runs are gone still shows its stored days', async () => {
    h.query.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM workflow_stats_daily'))
        return { rows: [{ day: '2026-11-10', started: 12, completed: 10, failed: 2, cancelled: 0, steps: 40, p50_ms: 900, p95_ms: 3000, errors: [[{ nodeId: 'n1', nodeType: 'http.request', error: 'boom', count: 2 }]] }] }
      return { rows: [{ n: 0 }] }
    })
    const r = await getInsights({ days: 30, now: new Date('2026-12-04T06:00:00Z') })
    expect(r.series).toHaveLength(30)
    expect(r.series.find(d => d.day === '2026-11-10')).toMatchObject({ started: 12, failed: 2 })
    expect(r.totals).toMatchObject({ started: 12, failed: 2, p95Ms: 3000 })
    expect(r.errors).toEqual([{ nodeId: 'n1', nodeType: 'http.request', error: 'boom', count: 2 }])
  })
})
