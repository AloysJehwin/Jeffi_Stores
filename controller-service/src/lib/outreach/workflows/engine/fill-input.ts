import type { WorkflowRunRow } from '../types'

/** Fills the run's inputs that are still empty; a value already there (typed, imported) always stays. Returns the names filled. */
export function fillInput(run: WorkflowRunRow, values: Record<string, unknown>): string[] {
  const data = { ...((run.context.trigger?.data ?? {}) as Record<string, unknown>) }
  const filled: string[] = []
  for (const [k, v] of Object.entries(values)) {
    const now = data[k]
    if (v === undefined || v === null || v === '' || (now !== undefined && now !== null && now !== '')) continue
    data[k] = v
    filled.push(k)
  }
  if (filled.length) run.context.trigger = { ...run.context.trigger, data }
  return filled
}
