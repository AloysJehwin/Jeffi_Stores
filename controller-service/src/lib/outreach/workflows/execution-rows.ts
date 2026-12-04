import { normalizePhone } from '../phone'
import { stopped, upsertWorkflowContact, type RunInputField } from './runs'
import { WorkflowError } from './store'
import type { WorkflowAudience } from './types'

// The checks typed rows pass before an execution is made from them.

export type RowProblem = { row: number; missing: string[]; error?: string }

/** A refusal the route answers with 400 { error, missing?, rows? }. `row` is the index into the submitted rows. */
export class ExecutionInputError extends WorkflowError {
  constructor(message: string, public missing?: string[], public rows?: RowProblem[]) {
    super(message, 400)
    this.name = 'ExecutionInputError'
  }
}

export const present = (v: unknown) => v !== undefined && v !== null && !(typeof v === 'string' && v.trim() === '')
export const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '')

/** The contact a row makes (its contact fields, the rest on extra) and the rest of the row. */
export function rowContact(row: Record<string, unknown>) {
  const { phone, name, owner_name, business_name, ...rest } = row
  return { rest, input: { phone: text(phone), name: text(name) || text(owner_name) || null, businessName: text(business_name) || null, extra: { ...rest, ...(owner_name ? { owner_name } : {}) } } }
}

function refuse(bad: RowProblem[], fields: RunInputField[]): never {
  const names = [...new Set(bad.flatMap(b => b.missing))]
  const first = bad[0]
  const message = first.error
    ? `Row ${first.row + 1}: ${first.error}`
    : `Every subject needs everything a real run carries. Missing: ${names.map(n => fields.find(f => f.path === n)?.label ?? n).join(', ')}`
  throw new ExecutionInputError(message, names, bad)
}

/** Every row has the required fields and, when it gives a phone, a usable one. */
export function checkRows(inputs: Record<string, unknown>[], fields: RunInputField[]): void {
  const required = fields.filter(f => f.required)
  const bad: RowProblem[] = []
  inputs.forEach((row, i) => {
    const missing = required.filter(f => !present(row[f.path])).map(f => f.path)
    const badPhone = present(row.phone) && !normalizePhone(row.phone)
    if (missing.length || badPhone) bad.push({ row: i, missing, ...(badPhone ? { error: 'Invalid phone number' } : {}) })
  })
  if (bad.length) refuse(bad, fields)
}

/** A test is checked before it is created: each row's contact must resolve and not be refused by startRun (audience, opt-out). */
export async function checkTestRows(inputs: Record<string, unknown>[], audience: WorkflowAudience, dry: boolean, fields: RunInputField[]): Promise<void> {
  const bad: RowProblem[] = []
  for (const [i, row] of inputs.entries()) {
    const error = await (async (): Promise<string | null> => {
      const c = await upsertWorkflowContact(audience, rowContact(row).input)
      if ((c.kind ?? 'lead') !== audience) return "Not this workflow's audience"
      if (!dry && (await stopped(c))) return 'Opted out or suppressed'
      return null
    })().catch(e => (e as Error)?.message || 'The row could not be used')
    if (error) bad.push({ row: i, missing: [], error })
  }
  if (bad.length) refuse(bad, fields)
}
