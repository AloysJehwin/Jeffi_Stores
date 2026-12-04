import { outreachPool } from '../../db'
import type { WaitSpec } from '../types'

// Parallel branches (WP2.1): rows, groups and the join rule. No imports from drive.ts: it orchestrates, this only reads and writes.

export type BranchStatus = 'running' | 'waiting' | 'arrived' | 'joining' | 'ended' | 'done' | 'cancelled'
/** The rows the engine keeps in memory for an advance; done and cancelled ones are history. */
export const LIVE_BRANCH: readonly BranchStatus[] = ['running', 'waiting', 'arrived', 'joining', 'ended']

export interface BranchRow {
  id: string
  run_id: string
  /** The branch that forked this one; null when the run itself did. */
  parent_branch_id: string | null
  fork_node_id: string
  fork_seq: number
  exit: string
  node_id: string | null
  status: BranchStatus
  wait: WaitSpec | null
  wake_at: string | null
  output: Record<string, unknown> | null
  deadline_at: string | null
  created_at: string
  finished_at: string | null
}

export interface Q {
  query(sql: string, params?: unknown[]): Promise<{ rows?: any[]; rowCount?: number | null }>
}

const isoOrNull = (v: unknown): string | null => (v == null ? null : new Date(v as string).toISOString())

export function toBranch(r: any): BranchRow {
  return {
    id: String(r.id),
    run_id: String(r.run_id),
    parent_branch_id: r.parent_branch_id ?? null,
    fork_node_id: r.fork_node_id,
    fork_seq: Number(r.fork_seq),
    exit: r.exit,
    node_id: r.node_id ?? null,
    status: r.status,
    wait: r.wait ?? null,
    wake_at: isoOrNull(r.wake_at),
    output: r.output ?? null,
    deadline_at: isoOrNull(r.deadline_at),
    created_at: isoOrNull(r.created_at) ?? new Date().toISOString(),
    finished_at: isoOrNull(r.finished_at),
  }
}

export async function loadLiveBranches(runId: string): Promise<BranchRow[]> {
  const r = await outreachPool().query(`SELECT * FROM workflow_run_branches WHERE run_id = $1 AND status IN ('running', 'waiting', 'arrived', 'joining', 'ended') ORDER BY created_at, id`, [runId])
  return (r.rows ?? []).map(toBranch)
}

export async function insertBranches(q: Q, rows: BranchRow[]): Promise<void> {
  for (const b of rows) {
    await q.query(
      `INSERT INTO workflow_run_branches (id, run_id, parent_branch_id, fork_node_id, fork_seq, exit, node_id, status, wait, wake_at, output, deadline_at, created_at, finished_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11::jsonb, $12, $13, $14)`,
      [b.id, b.run_id, b.parent_branch_id, b.fork_node_id, b.fork_seq, b.exit, b.node_id, b.status, b.wait ? JSON.stringify(b.wait) : null, b.wake_at, b.output ? JSON.stringify(b.output) : null, b.deadline_at, b.created_at, b.finished_at]
    )
  }
}

/** Writes every mutable field of one branch. */
export async function writeBranch(q: Q, b: BranchRow): Promise<void> {
  await q.query(`UPDATE workflow_run_branches SET node_id = $2, status = $3, wait = $4::jsonb, wake_at = $5, output = $6::jsonb, finished_at = $7 WHERE id = $1`, [
    b.id,
    b.node_id,
    b.status,
    b.wait ? JSON.stringify(b.wait) : null,
    b.wake_at,
    b.output ? JSON.stringify(b.output) : null,
    b.finished_at,
  ])
}

/** The run ended: every branch still open is cancelled and its wait closed. */
export async function cancelRunBranches(runId: string): Promise<void> {
  await outreachPool().query(`UPDATE workflow_run_branches SET status = 'cancelled', wait = NULL, wake_at = NULL, finished_at = now() WHERE run_id = $1 AND status IN ('running', 'waiting', 'arrived', 'joining', 'ended')`, [runId])
}

export const groupKey = (b: Pick<BranchRow, 'parent_branch_id' | 'fork_node_id' | 'fork_seq'>) => `${b.parent_branch_id ?? ''}|${b.fork_node_id}|${b.fork_seq}`

/** Branches of one fork execution, in creation order. */
export function groupsOf(live: readonly BranchRow[]): BranchRow[][] {
  const m = new Map<string, BranchRow[]>()
  for (const b of live) m.set(groupKey(b), [...(m.get(groupKey(b)) ?? []), b])
  return [...m.values()]
}

/** The rows below the given ones, through nested forks. */
export function descendantsOf(live: readonly BranchRow[], roots: readonly BranchRow[]): BranchRow[] {
  const ids = new Set(roots.map(b => b.id))
  const out: BranchRow[] = []
  for (let grew = true; grew; ) {
    grew = false
    for (const b of live) if (b.parent_branch_id && ids.has(b.parent_branch_id) && !ids.has(b.id)) (ids.add(b.id), out.push(b), (grew = true))
  }
  return out
}

export interface MergeOptions {
  mode: 'all' | 'first' | 'n'
  count: number
  timeoutMs: number
}

export function mergeOptions(config: Record<string, unknown>): MergeOptions {
  const mode = config.mode === 'first' || config.mode === 'n' ? config.mode : 'all'
  const count = Math.max(1, Math.floor(Number(config.count)) || 2)
  const mins = Number(config.timeoutMinutes)
  return { mode, count, timeoutMs: Number.isFinite(mins) && mins > 0 ? mins * 60_000 : 0 }
}

/** Enough branches arrived for the merge to let the run on. */
export function mergeSatisfied(group: readonly BranchRow[], o: MergeOptions): boolean {
  const arrived = group.filter(b => b.status === 'arrived').length
  if (o.mode === 'first') return arrived >= 1
  if (o.mode === 'n') return arrived >= Math.min(o.count, group.length)
  return arrived === group.length
}

/** The earliest moment the run has to look again: a parked branch's wake time or a merge's deadline. */
export function earliestWake(live: readonly BranchRow[]): string | null {
  const times = live.flatMap(b => [b.status === 'waiting' ? b.wake_at : null, b.status !== 'ended' ? b.deadline_at : null]).filter((t): t is string => !!t)
  return times.length ? times.reduce((a, b) => (Date.parse(a) <= Date.parse(b) ? a : b)) : null
}
