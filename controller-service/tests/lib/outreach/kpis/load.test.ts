import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn<(sql: string, values: unknown[]) => any>() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))

import { loadChannelCounts } from '@controller/lib/outreach/kpis/load'

const period = { from: '2026-12-01', to: '2026-12-28' }
const sqlWith = (part: string) => h.query.mock.calls.find(c => c[0].includes(part))![0]
const EVENTS = 'FROM outreach_events e JOIN outreach_contacts k'
const TOUCHED_BEFORE = (at: string) => `COALESCE((SELECT max(xs.started_at) FROM workflow_steps xs WHERE xs.run_id = x.workflow_run_id AND xs.started_at <= x.created_at), x.created_at) <= ${at}`

beforeEach(() => {
  h.query.mockReset()
  h.query.mockResolvedValue({ rows: [] })
})

describe('loadChannelCounts', () => {
  it("leaves out the workflow's own test numbers, and those of every workflow in the overall view", async () => {
    await loadChannelCounts({ workflowId: 'wf-1' }, period)
    expect(sqlWith(EVENTS)).toMatch(/NOT EXISTS \(SELECT 1 FROM workflows tw WHERE tw\.id = \$\d+::uuid AND jsonb_exists\(tw\.settings->'testNumbers', k\.phone\)\)/)
    h.query.mockClear()
    await loadChannelCounts({ tests: true }, period)
    expect(sqlWith(EVENTS)).toContain("OR EXISTS (SELECT 1 FROM workflows tw WHERE jsonb_exists(tw.settings->'testNumbers', k.phone)))")
  })

  it('credits a workflow with opt-outs, Showcase results and visits only after its own first call or message to the person', async () => {
    await loadChannelCounts({ workflowId: 'wf-1' }, period)
    expect(sqlWith('FROM outreach_suppressions o')).toContain(TOUCHED_BEFORE('o.created_at'))
    expect(sqlWith(EVENTS)).toContain(TOUCHED_BEFORE('e.created_at'))
    expect(sqlWith('FROM showcase_sessions ss')).toContain(TOUCHED_BEFORE('ss.started_at'))
    // The program's numbers have no first contact to wait for.
    h.query.mockClear()
    await loadChannelCounts({ program: 'showcase-offer' }, period)
    for (const [sql] of h.query.mock.calls) expect(sql).not.toContain('workflow_steps xs')
  })
})
