import { vi } from 'vitest'
import type { WorkflowGraph } from '@controller/lib/outreach/workflows/types'

// An in-memory stand-in for the tables the engine touches (workflow_runs, workflow_steps, outreach_contacts), shared by the
// conformance and engine-resilience tests. The engine test keeps its own copy; the SQL strings here follow engine.ts.

export interface FakeDb {
  runs: Record<string, any>
  steps: any[]
  contacts: Record<string, any>
  liveCall: boolean
  tick: number
  statements: string[]
  /** Lease renewals the heartbeat made. */
  heartbeats?: number
  /** workflow_run_branches rows (WP2.1). */
  branches: any[]
}

export const newDb = (contacts: Record<string, any> = {}): FakeDb => ({ runs: {}, steps: [], contacts, liveCall: false, tick: 1_800_000_000_000, statements: [], branches: [] })

/** `fallback` answers any SQL the engine does not issue (a node's own statements); by default they return no rows. */
export function makePool(d: FakeDb, fallback: (sql: string, p: any[]) => { rows: any[] } | Promise<{ rows: any[] }> = () => ({ rows: [] })) {
  const q = vi.fn(async (sql: string, p: any[] = []) => {
    const s = sql.replace(/\s+/g, ' ').trim()
    d.statements.push(s)
    if (/^(BEGIN|COMMIT|ROLLBACK)/.test(s)) return { rows: [] }
    if (s.startsWith('SELECT pg_advisory_xact_lock')) return { rows: [] }
    if (s.startsWith('SELECT 1 FROM outreach_calls')) return { rows: d.liveCall ? [{}] : [] }
    if (s.startsWith('SELECT * FROM outreach_contacts WHERE id')) return { rows: d.contacts[p[0]] ? [d.contacts[p[0]]] : [] }
    // recipientRefusal: every row with the number, any program.
    if (s.startsWith('SELECT status, opted_out_at FROM outreach_contacts WHERE phone')) return { rows: Object.values(d.contacts).filter((c: any) => c.phone === p[0]).map((c: any) => ({ status: c.status, opted_out_at: c.opted_out_at ?? null })) }
    if (s.startsWith('UPDATE workflow_runs SET lease_until = $2, lease_token = $5::uuid, updated_at = now() WHERE id = $1')) {
      const r = d.runs[p[0]]
      const open = r && (r.status === 'running' || r.status === 'waiting')
      if (!open || (r.lease_until && new Date(r.lease_until) >= p[2])) return { rows: [] }
      // A fourth parameter names the wait node the caller read the run at (engine fix in WORKFLOW_NODES_AUDIT.md); older engines pass none.
      if (p[3] != null && r.wait?.nodeId !== p[3]) return { rows: [] }
      r.lease_until = p[1]
      r.lease_token = p[4]
      return { rows: [{ ...r }] }
    }
    // A poison run's back-off, fenced by the token.
    if (s.startsWith('UPDATE workflow_runs SET lease_until = $2, advance_errors = $3')) {
      const r = d.runs[p[0]]
      if (!r || !['running', 'waiting'].includes(r.status) || r.lease_token !== p[4]) return { rows: [], rowCount: 0 }
      Object.assign(r, { lease_until: p[1], advance_errors: p[2], last_advance_error: p[3] })
      return { rows: [], rowCount: 1 }
    }
    // The heartbeat: renews only while the run is open and the token is still the caller's.
    if (s.startsWith('UPDATE workflow_runs SET lease_until = $2 WHERE id = $1')) {
      const r = d.runs[p[0]]
      if (s.includes('lease_token')) {
        if (!r || !['running', 'waiting'].includes(r.status) || r.lease_token !== p[2]) return { rows: [], rowCount: 0 }
        d.heartbeats = (d.heartbeats ?? 0) + 1
        r.lease_until = p[1]
        return { rows: [{ id: r.id }], rowCount: 1 }
      }
      r.lease_until = p[1]
      return { rows: [] }
    }
    if (s.startsWith('SELECT status, lease_token FROM workflow_runs WHERE id')) return { rows: d.runs[p[0]] ? [{ status: d.runs[p[0]].status, lease_token: d.runs[p[0]].lease_token }] : [] }
    if (s.startsWith('UPDATE workflow_runs SET lease_until = NULL WHERE id = $1')) {
      d.runs[p[0]].lease_until = null
      return { rows: [] }
    }
    if (s.startsWith('UPDATE workflow_runs SET status = $2, current_node_id = $3')) {
      // The save is fenced by the token claim() handed out (WP1.1): a writer that lost the lease gets no row.
      if (s.includes('lease_token = $13') && d.runs[p[0]].lease_token !== p[12]) return { rows: [], rowCount: 0 }
      // The save only writes an open run once the engine guards it (WORKFLOW_NODES_AUDIT.md); the SQL says so.
      if (s.includes("AND status IN ('running', 'waiting')") && !['running', 'waiting'].includes(d.runs[p[0]].status)) return { rows: [], rowCount: 0 }
      Object.assign(d.runs[p[0]], {
        status: p[1],
        current_node_id: p[2],
        context: JSON.parse(p[3]),
        wait: p[4] ? JSON.parse(p[4]) : null,
        wake_at: p[5],
        steps: p[6],
        outcome: p[7],
        error: p[8],
        finished_at: p[9],
        lease_until: p[10],
        advance_errors: 0,
        last_advance_error: null,
        updated_at: new Date(d.tick++).toISOString(),
      })
      return { rows: [] }
    }
    if (s.startsWith('INSERT INTO workflow_steps')) {
      if (d.runs[p[0]]?.lease_token !== p[11]) return { rows: [], rowCount: 0 }
      d.steps.push({ run_id: p[0], node_id: p[1], node_type: p[2], status: p[3], port: p[4], input: p[5] && JSON.parse(p[5]), output: p[6] && JSON.parse(p[6]), error: p[7], branch_id: p[12] ?? null })
      return { rows: [] }
    }
    if (s.startsWith("SELECT * FROM workflow_runs WHERE subject_type = 'contact'")) {
      const rows = Object.values(d.runs).filter((r: any) => r.subject_id === p[0] && r.status === 'waiting' && r.wait?.event === p[1])
      return { rows: rows.sort((a: any, b: any) => (a.updated_at < b.updated_at ? 1 : -1)).map((r: any) => ({ ...r })) }
    }
    // A no-subject event: waits whose match names the child run, and runs with no subject (params: kind, runId, parentRunId).
    if (s.startsWith("SELECT * FROM workflow_runs WHERE ((subject_type = 'none'")) {
      const rows = Object.values(d.runs).filter(
        (r: any) =>
          r.status === 'waiting' && (r.wait?.event === p[0] || r.wait?.events?.includes(p[0])) &&
          ((r.subject_type === 'none' && r.subject_id == null) || r.wait?.match?.runId === p[1] || r.wait?.match?.parentRunId === p[2])
      )
      return { rows: rows.map((r: any) => ({ ...r })) }
    }
    if (s.startsWith("SELECT * FROM workflow_runs WHERE status IN ('running', 'waiting')")) {
      const rows = Object.values(d.runs).filter((r: any) => {
        const open = r.status === 'running' || r.status === 'waiting'
        const free = !r.lease_until || new Date(r.lease_until) < p[0]
        const wake = (r.wake_at && new Date(r.wake_at) <= p[0]) || (r.status === 'running' && !r.wake_at)
        return open && free && wake
      })
      return { rows: rows.map((r: any) => ({ ...r })) }
    }
    if (s.startsWith('SELECT w.*, v.graph AS version_graph')) return { rows: [] }
    // Parallel branches (WP2.1): columns as in database/tables/workflow-branches.sql, params as in engine/branches.ts.
    if (s.startsWith('INSERT INTO workflow_run_branches')) {
      const j = (v: string | null) => (v ? JSON.parse(v) : null)
      d.branches.push({ id: p[0], run_id: p[1], parent_branch_id: p[2], fork_node_id: p[3], fork_seq: p[4], exit: p[5], node_id: p[6], status: p[7], wait: j(p[8]), wake_at: p[9], output: j(p[10]), deadline_at: p[11], created_at: p[12], finished_at: p[13] })
      return { rows: [], rowCount: 1 }
    }
    if (s.startsWith('UPDATE workflow_run_branches SET node_id = $2')) {
      const b = d.branches.find(x => x.id === p[0])
      if (b) Object.assign(b, { node_id: p[1], status: p[2], wait: p[3] ? JSON.parse(p[3]) : null, wake_at: p[4], output: p[5] ? JSON.parse(p[5]) : null, finished_at: p[6] })
      return { rows: [], rowCount: b ? 1 : 0 }
    }
    if (s.startsWith("UPDATE workflow_run_branches SET status = 'cancelled'")) {
      for (const b of d.branches) if (b.run_id === p[0] && ['running', 'waiting', 'arrived', 'joining', 'ended'].includes(b.status)) Object.assign(b, { status: 'cancelled', wait: null, wake_at: null })
      return { rows: [] }
    }
    if (s.startsWith('SELECT * FROM workflow_run_branches WHERE run_id')) return { rows: d.branches.filter(b => b.run_id === p[0] && ['running', 'waiting', 'arrived', 'joining', 'ended'].includes(b.status)).map(b => ({ ...b })) }
    if (s.startsWith('SELECT r.*, b.id AS branch_id')) {
      const rows = d.branches
        .filter(b => b.status === 'waiting' && b.wait && d.runs[b.run_id] && ['running', 'waiting'].includes(d.runs[b.run_id].status) && d.runs[b.run_id].subject_id === p[0] && (b.wait.event === p[1] || b.wait.events?.includes(p[1])))
        .map(b => ({ ...d.runs[b.run_id], branch_id: b.id, branch_wait: b.wait }))
      return { rows }
    }
    return fallback(s, p)
  })
  return { query: q, connect: async () => ({ query: q, release: vi.fn() }) }
}

export const node = (id: string, type: string, config: Record<string, unknown> = {}) => ({ id, type, config, position: { x: 0, y: 0 } })
export const edge = (from: string, fromPort: string, to: string) => ({ id: `${from}.${fromPort}.${to}`, from, fromPort, to })
export const line = (nodes: ReturnType<typeof node>[], edges: ReturnType<typeof edge>[]): WorkflowGraph => ({ nodes, edges })

export const addRunTo = (d: FakeDb, graph: WorkflowGraph, runId = 'r1', wfId = 'w1', versionId = 'v1', over: Record<string, unknown> = {}, now = new Date('2026-12-02T06:00:00.000Z')) => {
  const trigger = graph.nodes.find(n => n.type.startsWith('trigger.'))!
  d.runs[runId] = {
    id: runId, workflow_id: wfId, version_id: versionId, subject_type: 'contact', subject_id: 'c1', status: 'running', current_node_id: trigger.id,
    context: { trigger: { kind: trigger.type, data: {} }, vars: {}, nodes: {} }, wait: null, wake_at: null, lease_until: null, source: 'manual', source_ref: null,
    outcome: null, error: null, steps: 0, started_at: now.toISOString(), updated_at: new Date(d.tick++).toISOString(), finished_at: null, ...over,
  }
  return d.runs[runId]
}

export const stepLog = (d: FakeDb) => d.steps.map(s => `${s.node_id}:${s.status}${s.port ? ':' + s.port : ''}`)
