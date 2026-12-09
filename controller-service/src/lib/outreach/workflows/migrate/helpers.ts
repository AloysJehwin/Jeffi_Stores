import type { EdgeKind, WorkflowEdge, WorkflowNode } from '../types'

// Building blocks for upgrades; apart from index.ts so the family tables import them without an import cycle.

/** A Switch on `value` with one exit per case, placed right of `after`; used when several old exits become one. Its "default" exit is off unless an old exit leads there. */
export function switchNode(id: string, after: WorkflowNode, value: string, cases: string[], label?: string, withDefault = false): WorkflowNode {
  return { id, type: 'logic.switch', ...(label ? { label } : {}), config: { value, cases, ...(withDefault ? {} : { fallback: 'none' }) }, position: { x: after.position.x + 220, y: after.position.y } }
}

/** A sub-node placed under its parent. */
export function subNodeAt(id: string, type: string, parent: WorkflowNode, config: Record<string, unknown>, slot = 0, label?: string): WorkflowNode {
  return { id, type, ...(label ? { label } : {}), config, position: { x: parent.position.x - 80 + slot * 140, y: parent.position.y + 160 } }
}

export const edge = (from: string, fromPort: string, to: string, kind?: EdgeKind): WorkflowEdge => ({
  id: `e_${from}_${fromPort}_${to}`,
  from,
  fromPort,
  to,
  ...(kind && kind !== 'main' ? { kind } : {}),
})
