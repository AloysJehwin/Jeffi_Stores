import { declaredInputs, type CallableInput } from '../node-manifest/callable'
import type { NodeExecutor } from './types'

const blank = (v: unknown) => v === undefined || v === null || v === ''

/** The inputs the workflow's published version declares on trigger.workflow; null when it has another trigger (or cannot be read). */
export async function childContract(workflowId: string): Promise<{ inputs: CallableInput[] } | null> {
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
export async function callableInputsByWorkflow(): Promise<Map<string, CallableInput[]>> {
  const { outreachPool } = await import('../../db')
  const r = await outreachPool().query(`SELECT w.id, v.graph FROM workflows w JOIN workflow_versions v ON v.id = w.current_version_id WHERE w.scope = 'outreach'`)
  const out = new Map<string, CallableInput[]>()
  for (const row of r.rows as { id: string; graph: { nodes?: { type: string; config?: unknown }[] } }[]) {
    const trigger = row.graph?.nodes?.find(n => n.type === 'trigger.workflow')
    if (trigger) out.set(row.id, declaredInputs(trigger.config))
  }
  return out
}

/** One value as its declared type; an error text when it does not fit. */
export function coerceInput(input: CallableInput, value: unknown): { value: unknown } | { error: string } {
  switch (input.type) {
    case 'number': {
      const n = typeof value === 'number' ? value : Number(String(value).trim())
      return Number.isFinite(n) ? { value: n } : { error: `bad_input:${input.name}` }
    }
    case 'boolean':
      return { value: value === true || ['true', '1', 'yes'].includes(String(value).trim().toLowerCase()) }
    case 'json':
      if (typeof value !== 'string') return { value }
      try {
        return { value: JSON.parse(value) }
      } catch {
        return { error: `bad_input:${input.name}` }
      }
    default:
      return { value: typeof value === 'string' ? value : typeof value === 'object' ? JSON.stringify(value) : String(value) }
  }
}

/** What a caller mapped, as the child's trigger data: required inputs present, each coerced to its type. */
export function buildInputs(inputs: CallableInput[], mapped: Record<string, unknown>): { data: Record<string, unknown> } | { error: string } {
  const data: Record<string, unknown> = {}
  for (const i of inputs) {
    const v = mapped[i.name]
    if (blank(v)) {
      if (i.required) return { error: `missing_input:${i.name}` }
      continue
    }
    const c = coerceInput(i, v)
    if ('error' in c) return c
    data[i.name] = c.value
  }
  return { data }
}

// Hands the run's trigger data on, after checking the declared required inputs are there (a test or manual start can skip the caller's check).
const calledStart: NodeExecutor = {
  async execute(ctx) {
    const data = ctx.run.context.trigger.data ?? {}
    for (const i of declaredInputs(ctx.config)) if (i.required && blank(data[i.name])) return { kind: 'fail', error: `missing_input:${i.name}` }
    return { kind: 'next', port: 'out', output: { ...data } }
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
