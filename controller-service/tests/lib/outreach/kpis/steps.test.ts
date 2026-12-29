import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))

import { loadStepStats, loadWorkflowGraph } from '@controller/lib/outreach/kpis/steps'

const period = { from: '2026-12-01', to: '2026-12-28' }
const sql = () => String(h.query.mock.calls[0][0])
const values = () => h.query.mock.calls[0][1] as unknown[]

beforeEach(() => h.query.mockReset())

describe('loadWorkflowGraph', () => {
  it("takes the chosen version, else the period's last run's, else the published one, else the draft", async () => {
    const graph = { nodes: [{ id: 't', type: 'trigger.list' }], edges: [] }
    h.query.mockResolvedValue({ rows: [{ graph }] })
    expect(await loadWorkflowGraph('wf-1', null, period)).toEqual(graph)
    expect(values().slice(0, 2)).toEqual(['wf-1', null])
    expect(sql()).toMatch(/COALESCE\(\s*\(SELECT v\.graph FROM workflow_versions v WHERE v\.id = \$2::uuid/)
    expect(sql()).toContain('ORDER BY r.started_at DESC LIMIT 1')
    expect(sql()).toContain('NOT COALESCE(r.is_test OR r.is_dry, false)')
    expect(sql()).toMatch(/w\.current_version_id\),\s*w\.draft_graph\)/)
  })

  it('gives null for a missing workflow or a graph without nodes and edges', async () => {
    h.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ graph: { nodes: [] } }] })
    expect(await loadWorkflowGraph('wf-1', 'v-1', period)).toBeNull()
    expect(await loadWorkflowGraph('wf-1', null, period)).toBeNull()
    expect(values()[1]).toBe('v-1')
  })
})

describe('loadStepStats', () => {
  it("reads each node's runs, failures and waits from the step log of real runs", async () => {
    h.query.mockResolvedValue({
      rows: [
        { node_id: 'c', node_type: 'call.place', runs: '5', failed: 1, held: 0, retries: '2', top_error: 'No answer', waited: 4, still: 1, wait_p50: '1234.6', wait_p90: 98765.4 },
        { node_id: 't', node_type: 'trigger.list', runs: 5, failed: 0, held: 0, retries: 0, top_error: null, waited: 0, still: 0, wait_p50: null, wait_p90: null },
      ],
    })
    expect(await loadStepStats('wf-1', null, period)).toEqual([
      { nodeId: 'c', type: 'call.place', runs: 5, failed: 1, held: 0, retries: 2, topError: 'No answer', waited: 4, stillWaiting: 1, waitP50Ms: 1235, waitP90Ms: 98765 },
      { nodeId: 't', type: 'trigger.list', runs: 5, failed: 0, held: 0, retries: 0, topError: null, waited: 0, stillWaiting: 0, waitP50Ms: null, waitP90Ms: null },
    ])
    expect(values()[0]).toBe('wf-1')
    expect(sql()).toContain('NOT COALESCE(r.is_test OR r.is_dry, false)')
    expect(sql()).not.toContain('r.version_id')
    expect(sql()).toContain("r.status IN ('running', 'waiting') AS is_open")
  })

  it("measures each park to its own resume, and a timer to the run's next step or to wake_at while the run stands there", async () => {
    h.query.mockResolvedValue({ rows: [{ node_id: 'd', node_type: 'delay', runs: 5, failed: 0, held: 0, retries: 0, top_error: null, waited: 5, still: 5, wait_p50: 172800000, wait_p90: 172800000 }] })
    expect(await loadStepStats('wf-1', null, period)).toEqual([
      { nodeId: 'd', type: 'delay', runs: 5, failed: 0, held: 0, retries: 0, topError: null, waited: 5, stillWaiting: 5, waitP50Ms: 172800000, waitP90Ms: 172800000 },
    ])
    // A park ends at the node's next result after it; a re-wait goes on with the park before it.
    expect(sql()).toContain("min(st.started_at) FILTER (WHERE st.status IN ('ok', 'error')) OVER (w ROWS BETWEEN 1 FOLLOWING AND UNBOUNDED FOLLOWING) AS resumed")
    expect(sql()).toContain("WHERE status = 'waiting' AND prev IS DISTINCT FROM 'waiting'")
    expect(sql()).toContain('is_open AND resumed IS NULL AS still')
    // A timer is its one 'ok' row holding only the time; it lasts to the next step of its run, else to wake_at.
    expect(sql()).toContain("s.status = 'ok' AND s.port = 'out' AND s.output = jsonb_build_object('until', s.output->'until')")
    expect(sql()).toContain('lead(st.started_at) OVER (PARTITION BY st.run_id, st.branch_id ORDER BY st.started_at, st.id) AS next_at')
    expect(sql()).toContain('COALESCE(next_at, CASE WHEN is_open THEN COALESCE(wake_at, until_at) END), is_open AND next_at IS NULL')
    expect(sql()).toContain('WHERE until_at > started_at')
  })

  it("reads an ask step's exits, and only test runs when asked", async () => {
    h.query.mockResolvedValue({ rows: [{ node_id: 'a', node_type: 'whatsapp.ask', runs: 6, failed: 0, held: 0, retries: 0, top_error: null, waited: 6, still: 1, wait_p50: 60000, wait_p90: 120000, answered: '4', no_answer: 1, stopped: 0 }] })
    const [a] = await loadStepStats('wf-1', null, period, true)
    expect(a.exits).toEqual({ answered: 4, noAnswer: 1, stopped: 0 })
    expect(sql()).toContain("bool_or(st.port = 'answered') AS answered")
    expect(sql()).toContain('COALESCE(r.is_test AND NOT r.is_dry, false)')
    expect(sql()).not.toContain('NOT COALESCE(r.is_test OR r.is_dry, false)')
  })

  it('narrows to one version when asked', async () => {
    h.query.mockResolvedValue({ rows: [] })
    expect(await loadStepStats('wf-1', 'v-2', period)).toEqual([])
    expect(sql()).toMatch(/r\.version_id = \$\d+::uuid/)
    expect(values()).toContain('v-2')
  })
})
