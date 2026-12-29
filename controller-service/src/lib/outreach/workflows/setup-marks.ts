import { nodeSpec, refKind, visibleFields } from './node-manifest'
import type { RequirementKind } from './templates'
import type { WorkflowGraph, WorkflowNode } from './types'

// Template setup names a step it left a requirement out of "… (needs setup)"; the mark goes once nothing it marks is missing.

export const NEEDS_SETUP = ' (needs setup)'

/** The requirement a reference field holds, by its kind (refKind). */
export const SETUP_KINDS: Readonly<Record<string, RequirementKind>> = { skill: 'agent', agents: 'agent', list: 'list', workflow: 'workflow', workflows: 'workflow', template: 'whatsapp_template', sms_template: 'sms_template' }

const filled = (v: unknown): boolean => (Array.isArray(v) ? v.some(x => typeof x === 'string' && x.trim() !== '') : typeof v === 'string' && v.trim() !== '')

/** What setup would mark on this step now: an empty reference field (a workflow only where one is required) or a secret that is not set. */
export function stillNeedsSetup(node: Pick<WorkflowNode, 'type' | 'config'>, secrets: ReadonlySet<string>): boolean {
  const config = node.config ?? {}
  const spec = nodeSpec(node.type)
  for (const f of spec ? visibleFields(spec, config) : []) {
    const kind = SETUP_KINDS[refKind(f)]
    if (kind && (f.required || kind !== 'workflow') && !filled(config[f.key])) return true
  }
  return [...JSON.stringify(config).matchAll(/secrets\.([A-Z][A-Z0-9_]*)/g)].some(m => !secrets.has(m[1]))
}

/** The graph with the mark taken off every step that has all it needs; `secrets` is read only when a step carries the mark. */
export function settleSetupMarks(graph: WorkflowGraph, secrets: () => ReadonlySet<string>): WorkflowGraph {
  if (!graph.nodes.some(n => n.label?.endsWith(NEEDS_SETUP))) return graph
  const set = secrets()
  return {
    ...graph,
    nodes: graph.nodes.map(n => {
      if (!n.label?.endsWith(NEEDS_SETUP) || stillNeedsSetup(n, set)) return n
      const label = n.label.slice(0, -NEEDS_SETUP.length).trim()
      const out: WorkflowNode = { ...n }
      delete out.label
      if (label && label !== n.type) out.label = label
      return out
    }),
  }
}
