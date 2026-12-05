import { humanize, type WorkflowInput } from '@controller/lib/outreach/workflows/inputs'
import type { RunListRow } from '../workflows/types'

export const EXEC_API = '/api/admin/ecom/outreach/executions'

export type ExecMode = 'test' | 'production'
export type ExecStatus = 'scheduled' | 'starting' | 'running' | 'completed' | 'cancelled' | 'failed'
export type Repeat = 'none' | 'daily' | 'weekly'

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

/** A row's values, keyed by input name; typed (number, boolean) once edited in a TypedInput. */
export type InputRow = Record<string, unknown>

/** The server's refusal for a row: required inputs it lacks and per-field problems. */
export interface RowIssue {
  row: number
  missing: string[]
  problems?: { field: string; message: string }[]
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

export interface StartedWords {
  noRun: string
  partly: (values: { started: number; total: number; skipped: number }) => string
}
const STARTED_WORDS: StartedWords = { noRun: 'No run started', partly: v => `Started ${v.started} of ${v.total}; ${v.skipped} skipped` }

/** The toast for a created execution: failed, partly skipped, or started. Screens pass `words` in the viewer's language. */
export function startedToast(e: ExecutionRow, ok: string, words: StartedWords = STARTED_WORDS): { kind: 'error' | 'warning' | 'success'; text: string } {
  if (e.status === 'failed') return { kind: 'error', text: e.error ?? words.noRun }
  if ((e.skippedCount ?? 0) > 0) return { kind: 'warning', text: words.partly({ started: e.started, total: e.total, skipped: e.skippedCount! }) }
  return { kind: 'success', text: ok }
}

export const blankRow = (): InputRow => ({})
export const isBlank = (v: unknown) => v == null || (typeof v === 'string' && !v.trim())

/** A row without its blank values. */
export const cleanRow = (r: InputRow): InputRow => Object.fromEntries(Object.entries(r).filter(([, v]) => !isBlank(v)))

const present = (i: WorkflowInput, v: unknown) => i.type === 'boolean' || !isBlank(v)

/** Required inputs a row lacks (a boolean is never lacking: unset means false). */
export const missingIn = (inputs: WorkflowInput[], row: InputRow) => inputs.filter(i => i.required && !present(i, row[i.name])).map(i => i.name)

/** Rows with at least one value; an untouched trailing row is not a subject. */
export const filledRows = (rows: InputRow[]) => rows.filter(r => Object.values(r).some(v => !isBlank(v) && v !== false))

/** lower case, spaces and dashes to `_` */
export const normName = (s: string) => s.trim().toLowerCase().replace(/[\s-]+/g, '_')

/** Column for each input, matched by normalised name or label; unmatched inputs are left out. */
export function autoMap(columns: string[], inputs: WorkflowInput[]): Record<string, string> {
  const map: Record<string, string> = {}
  for (const i of inputs) {
    const keys = [normName(i.name), normName(i.label ?? humanize(i.name))]
    const c = columns.find(x => keys.includes(normName(x)))
    if (c !== undefined) map[i.name] = c
  }
  return map
}

/** Required inputs with no column. */
export const unmappedRequired = (inputs: WorkflowInput[], map: Record<string, string>) => inputs.filter(i => i.required && !map[i.name]).map(i => i.name)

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

/** CSV records re-keyed by input name through the column mapping. */
export function csvToRows(records: Record<string, string>[], map: Record<string, string>): InputRow[] {
  return records.map(rec => Object.fromEntries(Object.entries(map).filter(([, h]) => h).map(([name, h]) => [name, rec[h] ?? ''])))
}

/** Columns every list row carries; a list's own mapping keys come on top. */
export const LIST_BASE_COLUMNS = ['phone', 'business_name', 'owner_name', 'category', 'city', 'address', 'source', 'language']
