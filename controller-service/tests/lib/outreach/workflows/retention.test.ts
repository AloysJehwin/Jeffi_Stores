import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ query: vi.fn(), record: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: m.query }) }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: m.record }))

import { cleanupWorkflowData, getGlobalSettings, updateGlobalSettings } from '@controller/lib/outreach/workflows/retention'

const actor = { id: 'a1', label: 'admin:a1' }

beforeEach(() => {
  vi.clearAllMocks()
  m.record.mockResolvedValue(undefined)
})

describe('workflow retention', () => {
  it('returns the defaults when there is no settings row, without inserting', async () => {
    m.query.mockResolvedValueOnce({ rows: [] })
    expect(await getGlobalSettings()).toEqual({ retentionDays: 30, alertOnFailure: false, lastCleanupAt: null, lastCleanup: null, updatedBy: null, updatedAt: null })
    expect(m.query).toHaveBeenCalledTimes(1)
  })

  it('validates the retention, upserts only the given keys and audits', async () => {
    await expect(updateGlobalSettings({ retentionDays: 0 }, actor)).rejects.toMatchObject({ status: 400 })
    await expect(updateGlobalSettings({ retentionDays: 1.5 }, actor)).rejects.toMatchObject({ status: 400 })
    expect(m.query).not.toHaveBeenCalled()
    m.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ retention_days: 7, alert_on_failure: false, last_cleanup_at: null, last_cleanup: null, updated_by: 'admin:a1', updated_at: '2026-12-03T00:00:00Z' }] })
    const s = await updateGlobalSettings({ retentionDays: 7 }, actor)
    expect(s.retentionDays).toBe(7)
    expect(m.query.mock.calls[0][0]).toContain('retention_days')
    expect(m.query.mock.calls[0][0]).not.toContain('alert_on_failure')
    expect(m.record).toHaveBeenCalledWith(null, 'workflow_settings_updated', { actor: 'admin:a1', data: { retentionDays: 7 } })
  })

  it('is throttled: no claimed row means nothing is purged', async () => {
    m.query.mockResolvedValueOnce({ rows: [] })
    expect(await cleanupWorkflowData()).toBeNull()
    expect(m.query).toHaveBeenCalledTimes(1)
  })

  it('force purges runs and executions and records the counts', async () => {
    m.query
      .mockResolvedValueOnce({ rows: [{ retention_days: 14 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [], rowCount: 5 })
      .mockResolvedValueOnce({ rows: [], rowCount: 2 })
      .mockResolvedValueOnce({ rows: [] })
    const now = new Date('2026-12-03T00:00:00.000Z')
    expect(await cleanupWorkflowData({ force: true, now })).toEqual({ runs: 5, executions: 2, at: now.toISOString() })
    expect(m.query.mock.calls[2][1]).toEqual([14])
    expect(JSON.parse(m.query.mock.calls[4][1][0])).toEqual({ runs: 5, executions: 2, at: now.toISOString() })
  })
})
