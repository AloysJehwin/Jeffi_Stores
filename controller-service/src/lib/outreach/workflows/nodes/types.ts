import { AsyncLocalStorage } from 'node:async_hooks'
import type { OutreachCall, OutreachContact } from '../../types'
import type { NodeResult, WaitSpec, WorkflowEvent, WorkflowGraph, WorkflowNode, WorkflowRunRow } from '../types'

export interface NodeContext {
  run: WorkflowRunRow
  workflow: { id: string; slug: string; /** settings.testNumbers */ testNumbers?: string[] }
  graph: WorkflowGraph
  node: WorkflowNode
  /** The node's config with defaults filled in and {{templates}} rendered. */
  config: Record<string, any>
  /** The recipient row for this node: NO_CONTACT when none. */
  contact: OutreachContact
  /** What templates see: contact, trigger, vars, nodes. */
  scope: Record<string, unknown>
  /** The tools the graph's nodes may run, for invokeTool's allow-list. */
  allowedTools: string[]
  now: Date
  /** Fires when the node's time limit passes, the run is cancelled or its lease is lost: pass it to every request. */
  signal: AbortSignal
  /** Dry run (contract C8): send nothing. Defaults to the run's `is_dry`. */
  dry?: boolean
  /** The recipient is a test number (test-numbers.ts): no limit applies. */
  testRecipient?: boolean
  /** Run as an AI Agent's tool on this live call (node-tool.ts). */
  liveCall?: OutreachCall
  /** Items engine: which item of its list the node works on. */
  item?: number
}

/** The part of a key that sets one execution of a node apart: the run's step count, and the item when the node works through a list. */
export const stepKey = (ctx: Pick<NodeContext, 'run' | 'item'>): string => (ctx.item ? `${ctx.run.steps}.${ctx.item}` : String(ctx.run.steps))

const signals = new AsyncLocalStorage<AbortSignal>()
/** Runs `fn` with the node's signal reachable from helpers that take no context (the AI gateway call). */
export const withNodeSignal = <T>(signal: AbortSignal, fn: () => T): T => signals.run(signal, fn)
export const currentNodeSignal = (): AbortSignal | undefined => signals.getStore()

export interface ResumeResult {
  port: string
  output?: Record<string, unknown>
  /** Set by the engine: the event that resumed the wait. */
  heard?: string
}

/** A resume that parks the run on the same node again with a new wait (C10): no edge is followed. */
export interface ReWait {
  kind: 'wait'
  wait: Omit<WaitSpec, 'nodeId'>
  output?: Record<string, unknown>
  heard?: string
}

export const isReWait = (r: ResumeResult | KeepWaiting | ReWait | null | undefined): r is ReWait => (r as ReWait | null)?.kind === 'wait'

/** A waiting node that has not heard everything yet: its progress is saved on the run and the wait goes on. */
export interface KeepWaiting {
  keepWaiting: true
  /** Merged into the node's output on the run ({{nodes.<id>.*}}). */
  progress?: Record<string, unknown>
  /** Replaces the wait's match keys, e.g. to drop an event already counted. */
  match?: Record<string, unknown>
}

export const isKeepWaiting = (r: ResumeResult | KeepWaiting | ReWait): r is KeepWaiting => (r as KeepWaiting).keepWaiting === true

export interface NodeExecutor {
  execute(ctx: NodeContext): Promise<NodeResult>
  /** A waiting node turns the event (or its timeout) into the exit to take. Without it the first port is taken. */
  resume?(ctx: NodeContext, event: WorkflowEvent | 'timeout'): ResumeResult | KeepWaiting | ReWait | Promise<ResumeResult | KeepWaiting | ReWait>
  /** Held back by the dialler past the node's limit: what it answers instead of its failed or error exit. */
  gaveUp?(ctx: NodeContext, error: string): Promise<NodeResult>
}
