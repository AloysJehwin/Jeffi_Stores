import type { WorkflowInput } from '../workflows/inputs'

// Hands one lead from another page to the start form of the workflows. The values wait in this tab's session storage,
// never in the address (a phone number is among them), and are read once. Nothing starts by it: a person picks the
// workflow, looks at what is filled in and starts it.

const KEY = 'outreach:start-inputs'

/** By the names the workflows give their inputs (business_name, phone, city …). */
export type StartValues = Record<string, string>

/** False: this browser keeps nothing, and the form opens empty. */
export function handToStartForm(values: StartValues): boolean {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(values))
    return true
  } catch {
    return false
  }
}

/** What was handed over, the first time it is asked for. */
export function takeStartValues(): StartValues | null {
  try {
    const text = sessionStorage.getItem(KEY)
    sessionStorage.removeItem(KEY)
    const v: unknown = text ? JSON.parse(text) : null
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as StartValues) : null
  } catch {
    return null
  }
}

/** The values this workflow asks for, as its first row. A choice it does not offer is left open. */
export function startRow(inputs: readonly WorkflowInput[], values: StartValues): StartValues {
  const row: StartValues = {}
  for (const { name, options } of inputs) {
    const v = values[name]
    if (typeof v === 'string' && v && (!options || options.includes(v))) row[name] = v
  }
  return row
}
