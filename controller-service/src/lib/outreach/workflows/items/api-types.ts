// The items engine's editor API (client and server share these; no runtime imports).
//
//   POST /api/admin/ecom/outreach/workflows/[id]/items/execute     ExecuteRequest    -> ExecuteResponse
//   POST /api/admin/ecom/outreach/workflows/[id]/items/expression  ExpressionRequest -> ExpressionResponse
//   POST /api/admin/ecom/outreach/workflows/items/import-n8n       { json: unknown } -> ImportN8nResponse  (an n8n export or paste; 400 when unusable)
//   GET  /api/admin/ecom/outreach/workflows/[id]/items/export-n8n  -> ExportN8nResponse  (the draft as n8n JSON)

import type { WorkflowGraph } from '../types'
import type { RunData } from './types'

export type ExecuteMode =
  /** The whole workflow from a trigger (n8n "Execute workflow"). */
  | 'workflow'
  /** One node (n8n "Execute step"): with its parents' data in `runData` only that node runs, else everything that leads to it. */
  | 'step'

export interface ExecuteRequest {
  /** The editor's graph as it is now (saved or not). */
  graph: WorkflowGraph
  mode: ExecuteMode
  /** The node to run ('step'), or the trigger to start from ('workflow'; default: the first trigger). */
  nodeId?: string | null
  /** Data from the previous editor run: a step reuses its parents' outputs from here. */
  runData?: RunData | null
  /** Send nothing (default true): channel nodes and POST requests render what they would send. */
  dry?: boolean
  /** The editor's test chat: a 'workflow' run started from a Chat Trigger gets this message as its item. */
  chat?: ChatMessage | null
}

/** One message to a Chat Trigger: the item it outputs (with action 'sendMessage'). */
export interface ChatMessage {
  sessionId: string
  chatInput: string
}

export interface ExecuteLog {
  nodeId: string | null
  level: 'debug' | 'info' | 'warn' | 'error'
  message: string
  at: string
}

export interface ExecuteResponse {
  status: 'completed' | 'failed' | 'waiting'
  /** Every node's runs, the previous runData merged in for a step. */
  runData: RunData
  error?: { message: string; description?: string; nodeId?: string | null; itemIndex?: number }
  lastNodeId: string | null
  /** The node the run stopped at to wait (a Wait or call node); an editor run does not resume. */
  waitingOn?: string | null
  logs: ExecuteLog[]
  durationMs: number
}

export interface ExpressionRequest {
  graph: WorkflowGraph
  /** The node whose parameter is being edited: its input is the data $json reads. */
  nodeId: string
  /** The parameter value, '=' included ('={{ $json.name }}', '=Hi {{ $json.name }}'). */
  expression: string
  itemIndex?: number
  runData?: RunData | null
}

export type ExpressionResponse =
  | { ok: true; value: unknown; /** typeof, 'array' or 'null'. */ type: string; /** Mixed text and code: the string result. */ text: string }
  | { ok: false; error: string }

export interface ImportN8nResponse {
  graph: WorkflowGraph
  /** Nodes that were replaced by a placeholder, parameters dropped, credentials to set up. */
  warnings: string[]
}

export interface ExportN8nResponse {
  /** The n8n workflow file: { name, nodes, connections, pinData, settings, ... }. */
  json: unknown
  /** What could not be carried over (nodes with no n8n type, trimmed retries, dropped connections). */
  warnings: string[]
}
