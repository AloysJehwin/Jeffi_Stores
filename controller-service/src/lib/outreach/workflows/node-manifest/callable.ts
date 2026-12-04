import type { NodeSpec } from './types'

export const CALLABLE_INPUT_TYPES = ['text', 'number', 'boolean', 'json'] as const
export type CallableInputType = (typeof CALLABLE_INPUT_TYPES)[number]

/** One input a callable workflow declares on its trigger.workflow node. */
export interface CallableInput {
  name: string
  type: CallableInputType
  required?: boolean
  description?: string
}

export const INPUT_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/

/** The declared inputs of a trigger.workflow config, ignoring malformed entries. */
export function declaredInputs(config: unknown): CallableInput[] {
  const raw = (config as { inputs?: unknown } | null)?.inputs
  if (!Array.isArray(raw)) return []
  const out: CallableInput[] = []
  for (const x of raw) {
    if (!x || typeof x !== 'object') continue
    const o = x as Record<string, unknown>
    const name = typeof o.name === 'string' ? o.name.trim() : ''
    if (!INPUT_NAME.test(name) || out.some(i => i.name === name)) continue
    const type = CALLABLE_INPUT_TYPES.includes(o.type as CallableInputType) ? (o.type as CallableInputType) : 'text'
    const description = typeof o.description === 'string' ? o.description.trim().slice(0, 200) : ''
    out.push({ name, type, ...(o.required === true ? { required: true } : {}), ...(description ? { description } : {}) })
  }
  return out
}

export const CALLABLE_NODES: Record<string, NodeSpec> = {
  'trigger.workflow': {
    label: 'Called by another workflow',
    category: 'trigger',
    description: 'Runs when another workflow uses "Run workflow" on this one. Declare the inputs it takes; they arrive as {{trigger.data.<name>}}.',
    ports: ['out'],
    fields: [{ key: 'inputs', label: 'Inputs', kind: 'inputs', help: 'The caller fills these in and cannot start the workflow without the required ones.' }],
    trigger: true,
  },
  'trigger.error': {
    label: 'On workflow error',
    category: 'trigger',
    description: "Runs when another workflow fails. Set it as a workflow's error workflow, or as the platform default in the workflow settings.",
    ports: ['out'],
    fields: [],
    trigger: true,
    needsContact: false,
    outputs: [
      { key: 'failedRun', help: 'The failed run: { id, url }' },
      { key: 'workflow', help: 'The workflow that failed: { id, name }' },
      { key: 'node', help: 'The node it stopped at: { id, type, label }' },
      { key: 'error', help: 'The error text' },
      { key: 'lastSteps', help: 'Its last few steps: [{ nodeId, type, status, port, error }]' },
    ],
  },
  'workflow.return': {
    label: 'Return',
    category: 'flow',
    description: 'Ends a callable workflow and hands a result back to the workflow that called it, as {{nodes.<id>.output.result}}.',
    ports: [],
    fields: [
      { key: 'outcome', label: 'Outcome', kind: 'text', default: 'returned', help: 'Shown on the run; the caller reads it as {{nodes.<id>.output.outcome}}.' },
      { key: 'fields', label: 'Result', kind: 'mapping', help: 'Name and {{template}} pairs, for example channel = {{nodes.send.output.channel}}.' },
    ],
  },
}
