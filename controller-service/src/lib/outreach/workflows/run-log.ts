import { AsyncLocalStorage } from 'node:async_hooks'
import { outreachPool } from '../db'
import { redact } from './redact'
import type { LogKind, LogLevel, WorkflowRunLogRow } from './types'

// The run log (workflow_run_logs, infra/docs/plans/WORKFLOWS_UPGRADE.md §4). The engine runs each advance inside
// withRunLog(), so anything a node calls (fetch, tools) logs to the right run without being handed the logger. Lines
// are buffered and written in one insert per node; a failed write never stops a run.

export interface LogLine {
  level?: LogLevel
  kind: LogKind
  message: string
  data?: unknown
  durationMs?: number | null
  /** Defaults to the logger's current node and step. */
  nodeId?: string | null
  seq?: number | null
}

interface Row {
  level: LogLevel
  kind: LogKind
  message: string
  data: unknown
  duration_ms: number | null
  node_id: string | null
  seq: number | null
  created_at: Date
}

const MAX_LINES = 400
const MAX_MESSAGE = 1000
const MAX_DATA = 24_000
const PENDING_WAIT_MS = 2000

const capData = (v: unknown): unknown => {
  if (v === undefined || v === null) return null
  let s: string
  try {
    s = JSON.stringify(v)
  } catch {
    return { unserializable: true }
  }
  return s.length <= MAX_DATA ? v : { truncated: true, preview: s.slice(0, 4000) }
}

export const errorData = (e: unknown): { error: string; stack?: string } => {
  const err = e as Error | undefined
  const message = (err?.message || String(e ?? 'error')).slice(0, 1000)
  const stack = typeof err?.stack === 'string' ? err.stack.split('\n').slice(0, 15).join('\n') : undefined
  return stack ? { error: message, stack } : { error: message }
}

export class RunLogger {
  /** The step being run (workflow_steps.seq) and its node; lines without their own take these. */
  seq: number | null = null
  nodeId: string | null = null
  private rows: Row[] = []
  private pending = new Set<Promise<unknown>>()
  private secrets: string[] = []
  private dropped = 0

  constructor(
    readonly runId: string,
    readonly workflowId: string | null
  ) {}

  /** Values never to store (the secrets a node resolved): replaced wherever they appear. */
  addSecrets(values: string[]): void {
    for (const v of values) if (typeof v === 'string' && v.length >= 4 && !this.secrets.includes(v)) this.secrets.push(v)
  }

  get secretValues(): readonly string[] {
    return this.secrets
  }

  add(line: LogLine): void {
    try {
      if (this.rows.length >= MAX_LINES) {
        this.dropped++
        return
      }
      const message = String(redact(String(line.message ?? ''), { secrets: this.secrets })).slice(0, MAX_MESSAGE)
      this.rows.push({
        level: line.level ?? 'info',
        kind: line.kind,
        message,
        data: capData(line.data === undefined ? null : redact(line.data, { secrets: this.secrets })),
        duration_ms: line.durationMs == null || !Number.isFinite(line.durationMs) ? null : Math.max(0, Math.round(line.durationMs)),
        node_id: line.nodeId === undefined ? this.nodeId : line.nodeId,
        seq: line.seq === undefined ? this.seq : line.seq,
        created_at: new Date(),
      })
    } catch {
      /* logging never breaks a run */
    }
  }

  error(message: string, e: unknown, extra?: Record<string, unknown>): void {
    this.add({ level: 'error', kind: 'error', message, data: { ...errorData(e), ...(extra ?? {}) } })
  }

  /** Work that logs later (a response body still streaming); flush() waits for it a little. */
  track(p: Promise<unknown>): void {
    const q = p.catch(() => {}).finally(() => this.pending.delete(q))
    this.pending.add(q)
  }

  async flush(): Promise<void> {
    if (this.pending.size) {
      await Promise.race([Promise.allSettled([...this.pending]), new Promise(r => setTimeout(r, PENDING_WAIT_MS))])
    }
    if (this.dropped) {
      const n = this.dropped
      this.dropped = 0
      this.rows.push({ level: 'warn', kind: 'log', message: `${n} more log lines were dropped (at most ${MAX_LINES} per turn)`, data: null, duration_ms: null, node_id: this.nodeId, seq: this.seq, created_at: new Date() })
    }
    if (!this.rows.length) return
    const rows = this.rows
    this.rows = []
    const params: unknown[] = []
    const values = rows.map(r => {
      const base = params.length
      params.push(this.runId, this.workflowId, r.seq, r.node_id, r.level, r.kind, r.message, r.data == null ? null : JSON.stringify(r.data), r.duration_ms, r.created_at)
      return `(${Array.from({ length: 10 }, (_, i) => `$${base + i + 1}`).join(', ')})`
    })
    try {
      await outreachPool().query(
        `INSERT INTO workflow_run_logs (run_id, workflow_id, seq, node_id, level, kind, message, data, duration_ms, created_at) VALUES ${values.join(', ')}`,
        params
      )
    } catch (e) {
      console.error('[workflow] run log not written:', (e as Error)?.message ?? e)
    }
  }
}

const als = new AsyncLocalStorage<RunLogger>()

export function withRunLog<T>(logger: RunLogger, fn: () => Promise<T>): Promise<T> {
  return als.run(logger, fn)
}

export function currentRunLog(): RunLogger | undefined {
  return als.getStore()
}

/** One line outside an advance (a run started, an event in, a cancel). */
export async function logRunEvent(runId: string, workflowId: string | null, line: LogLine): Promise<void> {
  const l = new RunLogger(runId, workflowId)
  l.add({ nodeId: null, seq: null, ...line })
  await l.flush()
}

const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v))

/** Oldest first, after the id `afterId` (for a live tail). */
export async function listRunLogs(runId: string, o: { afterId?: string | number | null; limit?: number } = {}): Promise<WorkflowRunLogRow[]> {
  const limit = Math.min(Math.max(Math.trunc(o.limit ?? 500), 1), 2000)
  const after = o.afterId != null && /^\d+$/.test(String(o.afterId)) ? String(o.afterId) : '0'
  const r = await outreachPool().query(
    `SELECT id, run_id, seq, node_id, level, kind, message, data, duration_ms, created_at FROM workflow_run_logs
      WHERE run_id = $1 AND id > $2::bigint ORDER BY id LIMIT ${limit}`,
    [runId, after]
  )
  return (r.rows ?? []).map((x: any) => ({
    id: String(x.id),
    run_id: x.run_id,
    seq: x.seq == null ? null : Number(x.seq),
    node_id: x.node_id ?? null,
    level: x.level,
    kind: x.kind,
    message: x.message,
    data: x.data ?? null,
    duration_ms: x.duration_ms == null ? null : Number(x.duration_ms),
    created_at: iso(x.created_at),
  }))
}
