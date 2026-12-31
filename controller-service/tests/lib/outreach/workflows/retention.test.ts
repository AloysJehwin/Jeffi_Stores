import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ query: vi.fn(), record: vi.fn(), leftFiles: vi.fn(async () => 0), lostCalls: vi.fn(async () => 0) }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: m.query }) }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: m.record }))
vi.mock('@controller/lib/outreach/reply-files', () => ({ eraseLeftFiles: m.leftFiles }))
vi.mock('@controller/lib/outreach/lost-calls', () => ({ eraseLostCalls: m.lostCalls }))

import { cleanupWorkflowData, getGlobalSettings, updateGlobalSettings } from '@controller/lib/outreach/workflows/retention'

const actor = { id: 'a1', label: 'admin:a1' }

beforeEach(() => {
  vi.clearAllMocks()
  m.record.mockResolvedValue(undefined)
})

describe('workflow retention', () => {
  it('returns the defaults when there is no settings row, without inserting', async () => {
    m.query.mockResolvedValueOnce({ rows: [] })
    expect(await getGlobalSettings()).toEqual({ retentionDays: 30, alertOnFailure: false, errorWorkflowId: null, lastCleanupAt: null, lastCleanup: null, updatedBy: null, updatedAt: null })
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

  it('clears the default error workflow without looking it up, and reads it back', async () => {
    m.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ retention_days: 30, alert_on_failure: false, error_workflow_id: null }] })
    const s = await updateGlobalSettings({ errorWorkflowId: null }, actor)
    expect(s.errorWorkflowId).toBeNull()
    expect(m.query.mock.calls[0][0]).toContain('error_workflow_id')
    expect(m.query.mock.calls[0][1]).toContain(null)
  })

  it('refuses a default error workflow that is missing or starts with another trigger', async () => {
    const id = '11111111-1111-4111-8111-111111111111'
    m.query.mockResolvedValueOnce({ rows: [] })
    await expect(updateGlobalSettings({ errorWorkflowId: id }, actor)).rejects.toMatchObject({ status: 400 })
    m.query.mockResolvedValueOnce({ rows: [{ id, scope: 'outreach', draft_graph: { nodes: [{ id: 't', type: 'trigger.manual', config: {} }], edges: [] }, settings: {} }] })
    await expect(updateGlobalSettings({ errorWorkflowId: id }, actor)).rejects.toThrow(/On workflow error/)
  })

  it('is throttled: no claimed row means nothing is purged', async () => {
    m.query.mockResolvedValueOnce({ rows: [] })
    expect(await cleanupWorkflowData()).toBeNull()
    expect(m.query).toHaveBeenCalledTimes(1)
    expect(m.leftFiles).not.toHaveBeenCalled()
  })

  it('force purges runs and executions and records the counts', async () => {
    m.query
      .mockResolvedValueOnce({ rows: [{ retention_days: 14 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: ['r1', 'r2', 'r3', 'r4', 'r5'].map(id => ({ id })) })
      .mockResolvedValueOnce({ rows: [], rowCount: 2 })
      .mockResolvedValueOnce({ rows: [] })
    const now = new Date('2026-12-03T00:00:00.000Z')
    expect(await cleanupWorkflowData({ force: true, now })).toEqual({ runs: 5, executions: 2, at: now.toISOString() })
    expect(m.query.mock.calls[2][1]).toEqual([14])
    expect(JSON.parse(m.query.mock.calls[4][1][0])).toEqual({ runs: 5, executions: 2, at: now.toISOString() })
  })

  it('tries again for the files of erased contacts, and a failure there is only logged', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    m.query.mockResolvedValue({ rows: [], rowCount: 0 }).mockResolvedValueOnce({ rows: [{ retention_days: 14 }] })
    m.leftFiles.mockRejectedValueOnce(new Error('storage down'))
    expect(await cleanupWorkflowData()).toMatchObject({ runs: 0, executions: 0 })
    expect(m.leftFiles).toHaveBeenCalledTimes(1)
    expect(log.mock.calls.map(c => c[0])).toEqual(['[outreach] files of erased contacts are still there:'])
  })

  it('keeps annotated runs past retention', async () => {
    m.query.mockResolvedValue({ rows: [{ retention_days: 14 }], rowCount: 0 })
    await cleanupWorkflowData({ force: true })
    const del = m.query.mock.calls.map(c => String(c[0])).find(s => s.includes('DELETE FROM workflow_runs'))!
    expect(del).toContain('r.annotation IS NULL')
    for (const t of ['workflow_steps', 'workflow_run_logs', 'workflow_run_data', 'workflow_run_branches']) expect(del).toContain(`DELETE FROM ${t} WHERE run_id IN (SELECT id FROM gone)`)
  })
})
