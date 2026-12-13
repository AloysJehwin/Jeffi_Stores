// What expressions can read: the current node's input items, other nodes' outputs, paired-item lookups back along the
// path ($('Node').item), and run-wide values ($workflow, $execution, $vars).

import type { WorkflowGraph, WorkflowNode } from '../../types'
import type { Item, PairedItem, RunData, RunSource } from '../types'

export interface ExprScope {
  graph: WorkflowGraph
  node: WorkflowNode
  inputs: Item[][]
  source: (RunSource | null)[]
  runIndex: number
  runData: RunData
  workflow: { id: string; name: string; active: boolean }
  execution: { id: string; mode: 'test' | 'production'; resumeUrl?: string; resumeFormUrl?: string }
  vars: Record<string, unknown>
  /** The current node's state ($input.context, Loop Over Items). */
  context?: unknown
  /** A tool call's arguments ($fromAI). */
  toolArgs?: Record<string, unknown>
}

/** A node's name in expressions: its label, else its id. */
export const nodeName = (n: Pick<WorkflowNode, 'id' | 'label'>): string => n.label || n.id

export function findNode(graph: WorkflowGraph, name: string): WorkflowNode | null {
  return graph.nodes.find(n => n.label === name) ?? graph.nodes.find(n => n.id === name) ?? null
}

const firstPair = (p: Item['pairedItem'], fallback: number): PairedItem => {
  if (p === undefined || p === null) return { item: fallback }
  if (typeof p === 'number') return { item: p }
  if (Array.isArray(p)) return p[0] ?? { item: fallback }
  return p
}

export function exprData(scope: ExprScope): (kind: string, args: any) => unknown {
  const named = (name: unknown): WorkflowNode => {
    const n = findNode(scope.graph, String(name))
    if (!n) throw new Error(`There is no node called '${String(name)}'`)
    return n
  }
  const runsOf = (n: WorkflowNode) => {
    const runs = scope.runData[n.id]
    if (!runs?.length) throw new Error(`Node '${nodeName(n)}' hasn't run yet, so its data can't be read. Run it first (or pin its data).`)
    return runs
  }
  const outputOf = (n: WorkflowNode, branch?: number, run?: number): Item[] => {
    const runs = runsOf(n)
    const r = runs[run ?? runs.length - 1]
    if (!r) throw new Error(`Node '${nodeName(n)}' has no run ${run}`)
    return r.output[branch ?? 0] ?? []
  }
  const paired = (target: WorkflowNode, i: number): Item => {
    if (target.id === scope.node.id) throw new Error(`$('${nodeName(target)}') points at this node itself`)
    let src = scope.source[0] ?? null
    let idx = i
    for (let guard = 0; guard < 10_000 && src; guard++) {
      const nr = scope.runData[src.node]?.[src.run]
      const item = nr?.output[src.output]?.[idx]
      if (!item) break
      if (src.node === target.id) return item
      const p = firstPair(item.pairedItem, idx)
      src = nr!.source[p.input ?? 0] ?? null
      idx = p.item
    }
    runsOf(target)
    throw new Error(`Can't find the item of '${nodeName(target)}' that matches this one: it isn't on the path to this node or an earlier node broke the item pairing. Use $('${nodeName(target)}').first() or .all() instead.`)
  }
  return (kind, args) => {
    switch (kind) {
      case 'static': {
        const prev = scope.source[0]
        const prevNode = prev ? scope.graph.nodes.find(n => n.id === prev.node) : null
        return {
          runIndex: scope.runIndex,
          workflow: scope.workflow,
          execution: scope.execution,
          vars: scope.vars,
          parameter: scope.node.config,
          nodeId: scope.node.id,
          prevNode: prevNode ? { name: nodeName(prevNode), outputIndex: prev!.output, runIndex: prev!.run } : undefined,
        }
      }
      case 'item':
        return scope.inputs[0]?.[Number(args?.i) || 0] ?? null
      case 'input':
        return scope.inputs[Number(args?.b) || 0] ?? []
      case 'context':
        return scope.context ?? {}
      case 'paired':
        return paired(named(args?.node), Number(args?.i) || 0)
      case 'nodeItems':
        return outputOf(named(args?.node), args?.b, args?.r)
      case 'sameIndex': {
        const out = outputOf(named(args?.node))
        return out[Number(args?.i) || 0] ?? out[0] ?? null
      }
      case 'nodeParams':
        return named(args?.node).config
      case 'isExecuted':
        return !!scope.runData[named(args?.node).id]?.length
      case 'nodeRunIndex':
        return runsOf(named(args?.node)).length - 1
      case 'nodeContext':
        return {}
      case 'fromAI':
        return scope.toolArgs?.[String(args?.key)]
      default:
        throw new Error(`Unknown data request ${kind}`)
    }
  }
}
