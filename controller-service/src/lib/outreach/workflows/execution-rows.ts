import { coerceRow, humanize, type FieldProblem, type WorkflowInput } from './inputs'
import { recipientRefusal } from './recipient'
import { WorkflowError } from './store'
import { isTestRecipient } from './test-numbers'
import type { WorkflowSettings } from './types'

// The checks typed rows pass before an execution is made from them. Nothing is written here.

export type RowProblem = { row: number; missing: string[]; problems: FieldProblem[]; error?: string }

/** A refusal the route answers with 400 { error, missing?, rows? }. `row` is the index into the submitted rows. */
export class ExecutionInputError extends WorkflowError {
  constructor(message: string, public missing?: string[], public rows?: RowProblem[]) {
    super(message, 400)
    this.name = 'ExecutionInputError'
  }
}

export const present = (v: unknown) => v !== undefined && v !== null && !(typeof v === 'string' && v.trim() === '')
export const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '')

/** A row as typed or uploaded: the older `contact.city`, `trigger.data.plan` and `input.plan` mean `city` and `plan`. */
export function flatten(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(row)) out[k.replace(/^(contact|input)\./, '').replace(/^trigger\.data\./, '')] = v
  return out
}

/** Why a coerced row cannot start, from its subject phone: null when it can. Reads, never writes. */
export async function phoneRefusal(phone: unknown, o: { dry: boolean; test: boolean; settings?: WorkflowSettings | null }): Promise<string | null> {
  if (typeof phone !== 'string' || !phone || o.dry) return null
  // A test number is never refused.
  if (await isTestRecipient(phone, o.settings)) return null
  if (await recipientRefusal(phone)) return 'Opted out or suppressed'
  if (o.test) return `${phone} is not a test number (the workflow's Settings › Test numbers)`
  return null
}

/**
 * Every row coerced against the schema, its subject phone checked (opt-out; a non-dry test only reaches test numbers).
 * Returns the coerced rows; throws ExecutionInputError naming every bad row.
 */
export async function checkRows(rows: Record<string, unknown>[], schema: { inputs: WorkflowInput[]; subject: string | null }, o: { dry: boolean; test: boolean; settings?: WorkflowSettings | null }): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = []
  const bad: RowProblem[] = []
  for (const [i, raw] of rows.entries()) {
    const { data, problems } = coerceRow(schema.inputs, raw)
    const error = problems.length || !schema.subject ? null : await phoneRefusal(data[schema.subject], o)
    if (problems.length || error) bad.push({ row: i, missing: problems.filter(p => p.message === 'is required').map(p => p.field), problems, ...(error ? { error } : {}) })
    out.push(data)
  }
  if (bad.length) {
    const first = bad[0]
    const p = first.problems[0]
    const label = (f: string) => schema.inputs.find(x => x.name === f)?.label ?? humanize(f)
    const message = `Row ${first.row + 1}: ${first.error ?? `${label(p.field)} ${p.message}`}`
    throw new ExecutionInputError(message, [...new Set(bad.flatMap(b => b.missing))], bad)
  }
  return out
}
