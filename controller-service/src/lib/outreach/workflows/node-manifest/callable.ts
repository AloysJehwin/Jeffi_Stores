import { parseInputs, type WorkflowInput } from '../inputs'
import type { NodeSpec } from './types'

// Re-exported (live bindings) so inputs.ts can import the manifest without a load-time cycle.
export { INPUT_FIELD_TYPES as CALLABLE_INPUT_TYPES, INPUT_NAME } from '../inputs'
export type CallableInputType = WorkflowInput['type']
/** One input a callable workflow declares on its trigger.workflow node (the same schema every trigger uses). */
export type CallableInput = WorkflowInput

/** The declared inputs of a trigger.workflow config, ignoring malformed entries. */
export const declaredInputs = (config: unknown): CallableInput[] => parseInputs((config as { inputs?: unknown } | null)?.inputs)

export const CALLABLE_NODES: Record<string, NodeSpec> = {
  'trigger.workflow': {
    label: 'When Called by Another Workflow',
    app: 'Core',
    icon: 'subtask',
    category: 'trigger',
    description: 'Runs when another workflow uses "Run workflow" on this one. Declare the inputs it takes; they arrive as {{trigger.data.<name>}}.',
    ports: ['out'],
    fields: [{ key: 'inputs', label: 'Inputs', kind: 'inputs', help: 'The caller fills these in and cannot start the workflow without the required ones.' }],
    trigger: true,
  },
  'trigger.error': {
    label: 'Error Trigger',
    app: 'Core',
    icon: 'alert-triangle',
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
    deprecated: { replacedBy: 'end' },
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
