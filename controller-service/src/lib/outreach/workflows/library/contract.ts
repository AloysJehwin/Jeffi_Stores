import type { NodeSpec } from '../node-manifest/types'
import type { NodeContext, NodeExecutor } from '../nodes/types'
import type { WorkflowGraph, WorkflowNode } from '../types'

// What every node type provides. The engine, the editor, validation and dry runs reach nodes only through library/.

/** What the node would send or do, from its rendered config. Pure: no I/O beyond reads. */
export type DryFn = (ctx: NodeContext) => Record<string, unknown>
export type CheckFn = (node: WorkflowNode, graph: WorkflowGraph) => { level: 'error' | 'warning'; message: string; field?: string }[]

/** Per-type facts that were literals in the engine, validation and dry runs. */
export interface NodeHooks {
  /** The TOOL_MANIFEST tool(s) the node runs. */
  tool?: string | string[]
  /** Config key whose value names the tool (the generic tool node). */
  toolField?: string
  /** Config keys holding an agent slug/id, or a list of them. */
  agentFields?: string[]
  /** The engine waits for every branch (merge, parallel). */
  join?: boolean
  /** Runs a job on an agent: holds the per-run agent slot. */
  agent?: boolean
  /** `{{secrets.*}}` stay unrendered in the config. */
  keepSecrets?: boolean
  /** With keepSecrets: the config fields that may hold {{secrets.*}} (the node resolves them); the editor warns about it anywhere else. */
  secretFields?: string[]
  /** A dry run records what it would do and changes nothing. */
  sideEffect?: boolean
  /** Sends without a phone to lock (email). */
  sendsWithoutPhone?: boolean
  /** Never tested alone in the editor. */
  testAlone?: false
  /** A dry run lets read-only requests through and describes the rest (http.request). */
  dryRequest?: boolean
  /** An AI node that is not an `ai.*` type but works through the gateway and honours `skipAiInDryRun`. */
  ai?: boolean
  /** A dry run parks after sending: the event the node waits on, its match key and default minutes. */
  dryWait?: { event: 'whatsapp.reply' | 'agent.finished' | 'call.ended'; matchKey?: 'jobId' | 'callId'; minutes: number }
  /** A cycle through this node ends on its own (For each). */
  bounded?: boolean
  /** A trigger that can start runs with no subject phone. */
  noSubject?: boolean
  /** A trigger that listens for store/platform events and reads their inputs. */
  eventTrigger?: boolean
  /** A trigger fed by an HTTP call to the workflow's webhook URL. */
  webhookTrigger?: boolean
}

export interface NodeModule {
  type: string
  spec: NodeSpec
  executor: NodeExecutor
  hooks: NodeHooks
  dry?: DryFn
  check?: CheckFn
}
