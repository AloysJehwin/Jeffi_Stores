import type { OutreachContact } from '../../types'
import type { NodeResult, WorkflowAudience, WorkflowEvent, WorkflowGraph, WorkflowNode, WorkflowRunRow } from '../types'

export interface NodeContext {
  run: WorkflowRunRow
  workflow: { id: string; slug: string; audience: WorkflowAudience }
  graph: WorkflowGraph
  node: WorkflowNode
  /** The node's config with defaults filled in and {{templates}} rendered. */
  config: Record<string, any>
  /** Fresh contact row. */
  contact: OutreachContact
  /** What templates see: contact, trigger, vars, nodes. */
  scope: Record<string, unknown>
  /** The tools the graph's nodes may run, for invokeTool's allow-list. */
  allowedTools: string[]
  now: Date
}

export interface ResumeResult {
  port: string
  output?: Record<string, unknown>
}

export interface NodeExecutor {
  execute(ctx: NodeContext): Promise<NodeResult>
  /** A waiting node turns the event (or its timeout) into the exit to take. Without it the first port is taken. */
  resume?(ctx: NodeContext, event: WorkflowEvent | 'timeout'): ResumeResult | Promise<ResumeResult>
}
