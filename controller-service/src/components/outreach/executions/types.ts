import type { RunListRow } from '../workflows/types'

export const EXEC_API = '/api/admin/ecom/outreach/executions'

export type ExecMode = 'test' | 'production'
export type ExecStatus = 'scheduled' | 'starting' | 'running' | 'completed' | 'cancelled' | 'failed'
export type Repeat = 'none' | 'daily' | 'weekly'

/** GET /executions/inputs: the fields a workflow needs from every subject. */
export interface InputField {
  path: string
  label: string
  required: boolean
  source?: string
}

export interface ExecutionRow {
  id: string
  workflowId: string
  workflowName: string
  version: number | null
  dry: boolean
  mode: ExecMode
  status: ExecStatus
  source: { kind: 'rows' | 'list'; listId?: string; listName?: string }
  total: number
  started: number
  counts: { running: number; waiting: number; completed: number; failed: number; cancelled: number }
  scheduledAt: string | null
  repeat: Repeat | null
  createdBy: string | null
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
  error: string | null
  /** Subjects that could not start (first 200) and how many in all. */
  skipped?: { row: number; reason: string; label?: string }[]
  skippedCount?: number
}

export interface ExecutionDetailData {
  execution: ExecutionRow
  runs: RunListRow[]
  runsTotal: number
}

/** A subject's values, keyed by input field path. */
export type InputRow = Record<string, string>

/** The server's refusal: which fields each row lacks. */
export interface RowIssue {
  row: number
  missing: string[]
  error?: string
}

export const EXEC_STATUS_LABEL: Record<ExecStatus, string> = {
  scheduled: 'Scheduled', starting: 'Starting', running: 'Running', completed: 'Completed', cancelled: 'Cancelled', failed: 'Failed',
}
export const EXEC_STATUS_TONE: Record<ExecStatus, 'blue' | 'amber' | 'green' | 'red' | 'muted'> = {
  scheduled: 'amber', starting: 'blue', running: 'blue', completed: 'green', cancelled: 'muted', failed: 'red',
}
export const REPEAT_LABEL: Record<Repeat, string> = { none: 'Does not repeat', daily: 'Daily', weekly: 'Weekly' }

export const TEST_MAX_ROWS = 5

export const isActiveExec = (s: ExecStatus) => s === 'scheduled' || s === 'starting' || s === 'running'

/** The toast for a created execution: failed, partly skipped, or started. */
export function startedToast(e: ExecutionRow, ok: string): { kind: 'error' | 'warning' | 'success'; text: string } {
  if (e.status === 'failed') return { kind: 'error', text: e.error ?? 'No run started' }
  if ((e.skippedCount ?? 0) > 0) return { kind: 'warning', text: `Started ${e.started} of ${e.total}; ${e.skippedCount} skipped` }
  return { kind: 'success', text: ok }
}

export const blankRow = (): InputRow => ({})
export const isBlank = (v: string | undefined) => !v || !v.trim()

/** Required fields a row lacks. */
export const missingIn = (fields: InputField[], row: InputRow) => fields.filter(f => f.required && isBlank(row[f.path])).map(f => f.path)

/** Rows with at least one value; an untouched trailing row is not a subject. */
export const filledRows = (rows: InputRow[]) => rows.filter(r => Object.values(r).some(v => !isBlank(v)))

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/** Which CSV header feeds which field: exact path, label, or the path's last segment, ignoring case and punctuation. */
export function mapHeaders(headers: string[], fields: InputField[]): { map: Record<string, string>; unmatched: string[] } {
  const map: Record<string, string> = {}
  for (const f of fields) {
    const keys = [f.path, f.label, f.path.split('.').pop() ?? f.path].map(norm)
    const h = headers.find(x => keys.includes(norm(x)))
    if (h !== undefined) map[f.path] = h
  }
  return { map, unmatched: fields.filter(f => f.required && !map[f.path]).map(f => f.path) }
}

/** Parses CSV text (quoted fields, doubled quotes, CRLF) into a header row and records. */
export function parseCsv(text: string): { headers: string[]; records: Record<string, string>[] } {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const src = text.replace(/^﻿/, '')
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"'
        i++
      } else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++
      row.push(cell)
      cell = ''
      rows.push(row)
      row = []
    } else cell += ch
  }
  if (cell !== '' || row.length) {
    row.push(cell)
    rows.push(row)
  }
  const [head = [], ...body] = rows.filter(r => r.some(c => c.trim()))
  const headers = head.map(h => h.trim())
  return { headers, records: body.map(r => Object.fromEntries(headers.map((h, i) => [h, (r[i] ?? '').trim()]))) }
}

/** CSV records re-keyed by field path through the header mapping. */
export function csvToRows(records: Record<string, string>[], map: Record<string, string>): InputRow[] {
  return records.map(rec => Object.fromEntries(Object.entries(map).map(([path, h]) => [path, rec[h] ?? ''])))
}
