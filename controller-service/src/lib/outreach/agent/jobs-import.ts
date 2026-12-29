import { columnKey, ImportError, parseTableFile } from '../import'
import { outreachPool } from '../db'
import { normalizePhone } from '../phone'
import { createJob } from './jobs'
import type { JobRow, JobSource } from './types'
import { getAgent } from './skill/store'

// CSV / XLSX rows as jobs (infra/docs/plans/OUTREACH_AGENTS.md §3): a mapping says which column fills which input.

export const MAX_JOB_ROWS = 2000
const CONCURRENCY = 5

export interface JobImportResult {
  created: number
  duplicates: number
  failed: { row: number; errors: string[] }[]
}

export interface JobRowResult {
  row: number
  job: JobRow | null
  created: boolean
  errors: string[]
}

/**
 * Creates one job per row. `columns` is { <inputName>: <normalised header> } and `values` is keyed the same way as the
 * table's rows. With `listId` the new jobs are linked to the list, and an agent without a dedupe input gets a per-list
 * source_ref (the contact's phone), so a phone already queued from this list is a duplicate, never a second job.
 */
export async function importJobRows(input: {
  skillId: string
  rows: { row: number; values: Record<string, string> }[]
  columns: Record<string, string>
  source: JobSource
  listId?: string | null
  actor: { id: string | null; label: string }
}): Promise<JobRowResult[]> {
  const agent = await getAgent(input.skillId)
  if (!agent) throw new ImportError('Agent not found', 404)
  const meta = agent.resolved.skill.meta
  const phoneKey = Object.entries(meta.inputs).find(([, s]) => s.role === 'contact')?.[0]
  const perList = !!input.listId && !meta.trigger.dedupe
  const out: JobRowResult[] = []
  for (let i = 0; i < input.rows.length; i += CONCURRENCY) {
    const part = await Promise.all(
      input.rows.slice(i, i + CONCURRENCY).map(async ({ row, values }): Promise<JobRowResult> => {
        const raw = Object.fromEntries(Object.entries(input.columns).map(([name, key]) => [name, values[key]]))
        try {
          const phone = perList && phoneKey ? normalizePhone(String(raw[phoneKey] ?? '')) : null
          const sourceRef = perList && phone ? `list:${input.listId}:${phone}` : undefined
          const r = await createJob({ skillId: input.skillId, inputs: raw, source: input.source, sourceRef, actor: input.actor })
          if (r.errors.length || !r.job) return { row, job: null, created: false, errors: r.errors.length ? r.errors : ['Could not create the job'] }
          if (r.created && input.listId) await outreachPool().query(`UPDATE outreach_jobs SET list_id = $2 WHERE id = $1 AND list_id IS NULL`, [r.job.id, input.listId])
          return { row, job: r.created && input.listId ? { ...r.job, list_id: input.listId } : r.job, created: r.created, errors: [] }
        } catch (e) {
          return { row, job: null, created: false, errors: [e instanceof Error ? e.message : 'failed'] }
        }
      })
    )
    out.push(...part)
  }
  return out.sort((a, b) => a.row - b.row)
}

/** `mapping` is { <inputName>: <column header> }; a row that fails the agent's input schema is reported, not imported. */
export async function importJobs(input: {
  skillId: string
  fileName: string
  buf: Buffer
  mapping: Record<string, string>
  /** Link the new jobs to a list (and dedupe per list). */
  listId?: string | null
  actor: { id: string | null; label: string }
}): Promise<JobImportResult> {
  const agent = await getAgent(input.skillId)
  if (!agent) throw new ImportError('Agent not found', 404)
  const spec = agent.resolved.skill.meta.inputs
  for (const name of Object.keys(input.mapping)) if (!spec[name]) throw new ImportError(`"${name}" is not an input of this agent`)
  for (const [name, s] of Object.entries(spec)) if (s.required && !input.mapping[name]) throw new ImportError(`Map a column to the required input "${name}"`)

  const table = parseTableFile(input.buf, input.fileName)
  if (table.fatal) throw new ImportError(table.fatal)
  if (table.rows.length > MAX_JOB_ROWS) throw new ImportError(`Too many rows (${table.rows.length}). Import at most ${MAX_JOB_ROWS} jobs at a time.`)
  const columns = Object.fromEntries(Object.entries(input.mapping).map(([name, header]) => [name, columnKey(header)]))
  for (const [name, key] of Object.entries(columns)) if (!table.headers.includes(key)) throw new ImportError(`The file has no column "${input.mapping[name]}" (mapped to ${name})`)

  const results = await importJobRows({ skillId: input.skillId, rows: table.rows, columns, source: 'csv', listId: input.listId, actor: input.actor })
  const out: JobImportResult = { created: 0, duplicates: 0, failed: [] }
  for (const r of results) {
    if (r.errors.length) out.failed.push({ row: r.row, errors: r.errors })
    else if (r.created) out.created++
    else out.duplicates++
  }
  out.failed.sort((a, b) => a.row - b.row)
  return out
}
