// Items mode (infra/docs/plans/WORKFLOWS_N8N_FULL_PARITY.md): every connection carries an array of items, as in n8n. Types only.

import type { WaitSpec, WorkflowEvent, WorkflowGraph, WorkflowNode, WorkflowRunRow } from '../types'

/** A file carried by an item: small files inline (base64, at most 1 MB), larger ones by URL. */
export interface BinaryRef {
  mimeType: string
  fileName?: string
  fileExtension?: string
  fileSize?: number
  data?: string
  url?: string
}

export interface PairedItem {
  item: number
  /** Input slot; absent = 0. */
  input?: number
}

export interface Item {
  json: Record<string, unknown>
  binary?: Record<string, BinaryRef>
  /** The input item(s) this one came from: how $('Node').item finds the matching item. */
  pairedItem?: PairedItem | PairedItem[]
  /** Set by a node running with onError 'continueRegularOutput' or 'continueErrorOutput'. */
  error?: { message: string; description?: string }
}

/** Which node, output slot and run fed a node run. */
export interface RunSource {
  node: string
  output: number
  run: number
}

/** One execution of a node (n8n's ITaskData). */
export interface NodeRun {
  startTime: number
  executionTime: number
  status: 'success' | 'error' | 'waiting' | 'disabled' | 'pinned'
  /** Items per output slot, in the order of the node's ports. */
  output: Item[][]
  /** Items it received per input slot (kept so the editor's input pane shows them). */
  input?: Item[][]
  source: (RunSource | null)[]
  error?: { message: string; description?: string; itemIndex?: number }
  /** True when the output was cut at the size cap. */
  truncated?: boolean
  logs?: string[]
}

/** node id -> its runs in order (a node in a loop runs several times). */
export type RunData = Record<string, NodeRun[]>

/** A node waiting on the stack: its inputs so far, per slot. */
export interface StackTask {
  node: string
  inputs: (Item[] | null)[]
  source: (RunSource | null)[]
}

/** What an items-mode run keeps on workflow_runs.context.items (run data itself lives in workflow_run_data). */
export interface ItemsState {
  stack: StackTask[]
  /** Multi-input nodes that have data on some inputs only. */
  waiting: Record<string, StackTask>
  /** The node parked on a wait, with the executor's own state to resume it. */
  pending?: { node: string; runIndex: number; inputs: Item[][]; source: (RunSource | null)[]; state?: unknown } | null
  /** Per-node state that lives for the execution (Loop Over Items keeps its remaining items here). */
  nodeState: Record<string, unknown>
  /** Runs so far per node (the next run index). */
  runCount: Record<string, number>
  lastNode?: string | null
  /** Node executions in this run, for the step limit. */
  executed: number
}

export interface HttpRequestOptions {
  method: string
  url: string
  headers?: Record<string, string>
  query?: Record<string, string | number | boolean | (string | number | boolean)[]>
  body?: unknown
  /** 'json' (default when body is an object), 'form' (x-www-form-urlencoded), 'multipart', 'raw', 'binary'. */
  bodyType?: 'json' | 'form' | 'multipart' | 'raw' | 'binary'
  contentType?: string
  timeoutMs?: number
  /** 'auto' guesses from content-type; 'file' returns a BinaryRef. */
  responseFormat?: 'auto' | 'json' | 'text' | 'file'
  fullResponse?: boolean
  ignoreHttpStatusErrors?: boolean
  followRedirects?: boolean
  maxRedirects?: number
  /** A workflow connection (workflow_connections.id) whose auth is applied. */
  connectionId?: string | null
}

export interface HttpResponse {
  status: number
  headers: Record<string, string>
  body: unknown
  binary?: BinaryRef
}

/** A default's literal type widened ('json' -> string), so param('mode', 0, 'json') compares with any mode. */
export type Widen<T> = T extends string ? string : T extends number ? number : T extends boolean ? boolean : T

/** What an items-mode executor gets. Parameters are read through param(), which evaluates expressions for one item. */
export interface ItemsContext {
  run: WorkflowRunRow
  workflow: { id: string; name: string; slug: string; active: boolean; timezone: string }
  graph: WorkflowGraph
  node: WorkflowNode
  /** Items per input slot (slot 0 for one-input nodes). */
  inputs: Item[][]
  runIndex: number
  /** A parameter, defaults filled, expressions evaluated with item `itemIndex` as $json. Dotted paths reach into collections ('options.batchSize'). */
  param<T = unknown>(name: string, itemIndex?: number, fallback?: T): Widen<T>
  /** Every parameter of the node evaluated for one item. */
  params(itemIndex?: number): Record<string, unknown>
  /** Evaluates an expression string ('={{ ... }}'; a string without '=' comes back as is) for one item; `extra` adds variables ($response, $pageCount). */
  evaluate(expression: string, itemIndex?: number, extra?: Record<string, unknown>): unknown
  /** A parameter as stored, expressions not evaluated (pagination parameters read $response later). */
  rawParam(name: string, fallback?: unknown): unknown
  /** This node's state for the execution (Loop Over Items); assign to keep it. */
  nodeState: { get<T>(): T | undefined; set(v: unknown): void }
  /** Another node's runs in this execution (by id). */
  runData(nodeId: string): NodeRun[]
  now: Date
  signal: AbortSignal
  /** The node's On Error is not "stop": catch an item's failure and output { json: { error }, error } for it instead (n8n continueOnFail). */
  continueOnFail: boolean
  /** The item a failed item becomes when continueOnFail is on. */
  errorItem(itemIndex: number, e: unknown): Item
  /** Test or manual run: pinned data applies; channel nodes send to test numbers only. */
  test: boolean
  /** Dry run: send nothing, render what would be sent. */
  dry: boolean
  helpers: {
    httpRequest(opts: HttpRequestOptions): Promise<HttpResponse>
    /** A platform secret's value by name (never logged). */
    secret(name: string): string | undefined
    /** Runs JavaScript in the sandbox (the Code node). */
    runCode(source: string, mode: 'all' | 'each', items: Item[]): Promise<{ items: Item[]; logs: string[] }>
    /** Puts bytes behind a URL the run can read later. */
    storeBinary(bytes: Uint8Array, meta: Omit<BinaryRef, 'data' | 'url'>): Promise<BinaryRef>
    readBinary(ref: BinaryRef): Promise<Uint8Array>
    /** Data kept across executions (n8n $getWorkflowStaticData): 'global' for the workflow, 'node' for this node. */
    staticData(scope: 'global' | 'node'): Promise<{ data: Record<string, unknown>; save(): Promise<void> }>
    /** Runs another workflow with these items; null when `wait` is false (the child runs on its own). */
    executeWorkflow(workflowId: string, items: Item[], opts: { wait: boolean }): Promise<Item[] | null>
    /** Sends the response of the webhook call that started this run (Respond to Webhook). */
    respond(res: { status: number; headers?: Record<string, string>; body?: unknown; binary?: BinaryRef }): Promise<void>
    /** The URL that resumes this run when it waits on a webhook ($execution.resumeUrl). */
    resumeUrl(): string
    /** Saves key-values on the execution, searchable in the executions list (Execution Data node). */
    setRunMeta(values: Record<string, string>): Promise<void>
    /** Sends an email from the platform's mailer (Send Email node); null `id` in a dry run. */
    sendEmail(msg: { from?: string; to: string; cc?: string; bcc?: string; replyTo?: string; subject: string; text?: string; html?: string; attachments?: BinaryRef[] }): Promise<{ id: string | null }>
  }
  log(level: 'debug' | 'info' | 'warn' | 'error', message: string, data?: unknown): void
}

export type ItemsResult =
  /** Items per output slot (ports in the node's order); an empty slot ends that branch. */
  | { kind: 'output'; outputs: Item[][] }
  /** Parks the run until an event; resume() turns it into an output. */
  | { kind: 'wait'; wait: Omit<WaitSpec, 'nodeId'>; state?: unknown }
  /** Parks the run until a time, then resume(ctx, 'timeout', state). */
  | { kind: 'delay'; until: string; state?: unknown }
  /** Stops the run as failed (Stop and Error). */
  | { kind: 'stop'; error: string }

export interface ItemsNodeExecutor {
  run(ctx: ItemsContext): Promise<ItemsResult>
  resume?(ctx: ItemsContext, event: WorkflowEvent | 'timeout', state: unknown): Promise<ItemsResult>
}

/** An item's json with nothing but plain data (functions, undefined and cycles dropped). */
export type ItemJson = Item['json']

export type { WorkflowNode }
