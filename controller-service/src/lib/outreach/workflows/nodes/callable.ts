import { coerceRow, type FieldProblem, type WorkflowInput } from '../inputs'
import { declaredInputs } from '../node-manifest/callable'
import type { NodeExecutor } from './types'

/** The inputs the workflow's published version declares on trigger.workflow; null when it has another trigger (or cannot be read). */
export async function childContract(workflowId: string): Promise<{ inputs: WorkflowInput[] } | null> {
  try {
    const { getVersion, getWorkflowRow } = await import('../store')
    const wf = await getWorkflowRow(workflowId)
    if (!wf?.current_version_id) return null
    const version = await getVersion(wf.current_version_id)
    const trigger = version?.graph.nodes.find(n => n.type === 'trigger.workflow')
    return trigger ? { inputs: declaredInputs(trigger.config) } : null
  } catch {
    return null
  }
}

/** For the editor: each workflow's declared inputs (published versions with a trigger.workflow only). */
export async function callableInputsByWorkflow(): Promise<Map<string, WorkflowInput[]>> {
  const { outreachPool } = await import('../../db')
  const r = await outreachPool().query(`SELECT w.id, v.graph FROM workflows w JOIN workflow_versions v ON v.id = w.current_version_id WHERE w.scope = 'outreach'`)
  const out = new Map<string, WorkflowInput[]>()
  for (const row of r.rows as { id: string; graph: { nodes?: { type: string; config?: unknown }[] } }[]) {
    const trigger = row.graph?.nodes?.find(n => n.type === 'trigger.workflow')
    if (trigger) out.set(row.id, declaredInputs(trigger.config))
  }
  return out
}

/** What a caller mapped, as the child's trigger data: each input checked and coerced by the shared schema rules. */
export function buildInputs(inputs: WorkflowInput[], mapped: Record<string, unknown>): { data: Record<string, unknown> } | { error: string } {
  const { data, problems } = coerceRow(inputs, mapped)
  if (problems.length) return { error: problemText(problems) }
  return { data }
}

const problemText = (problems: FieldProblem[]) => `missing or invalid inputs: ${problems.map(p => `${p.field} ${p.message}`).join('; ')}`

// Hands the run's trigger data on, coerced to the declared inputs (a test or manual start can skip the caller's check).
const calledStart: NodeExecutor = {
  async execute(ctx) {
    const r = buildInputs(declaredInputs(ctx.config), ctx.run.context.trigger.data ?? {})
    if ('error' in r) return { kind: 'fail', error: r.error }
    return { kind: 'next', port: 'out', output: { ...r.data } }
  },
}

const errorStart: NodeExecutor = {
  async execute(ctx) {
    return { kind: 'next', port: 'out', output: { ...(ctx.run.context.trigger.data ?? {}) } }
  },
}

// Ends the run and hands the rendered fields to the caller (engine: run.context.result and the workflow.finished event).
const workflowReturn: NodeExecutor = {
  async execute(ctx) {
    const raw = ctx.config.fields
    const result = raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...(raw as Record<string, unknown>) } : {}
    return { kind: 'end', outcome: String(ctx.config.outcome || 'returned').slice(0, 80), result }
  },
}

export const CALLABLE_EXECUTORS: Record<string, NodeExecutor> = {
  'trigger.workflow': calledStart,
  'trigger.error': errorStart,
  'workflow.return': workflowReturn,
}
