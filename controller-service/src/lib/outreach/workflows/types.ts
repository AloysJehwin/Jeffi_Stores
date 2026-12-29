// Outreach workflows: n8n-style graphs of typed nodes. Shared by the engine, the API and the canvas, so this file and
// node-manifest.ts import nothing at runtime. Design: infra/docs/plans/OUTREACH_WORKFLOWS.md.

import type { StickyNote } from './portable'

/** Where a workflow runs: the outreach engine handles 'outreach'; 'store' and 'platform' are for later phases. */
export const WORKFLOW_SCOPES = ['outreach', 'store', 'platform'] as const
export type WorkflowScope = (typeof WORKFLOW_SCOPES)[number]

/** What a run is about. Outreach runs are 'contact' (subject_id = outreach_contacts.id); 'none' has no id. */
export const SUBJECT_TYPES = ['contact', 'customer', 'order', 'product', 'store', 'none'] as const
export type SubjectType = (typeof SUBJECT_TYPES)[number]

export interface WorkflowSubject {
  type: SubjectType
  id: string | null
}

export const WORKFLOW_STATUSES = ['draft', 'active', 'paused'] as const
export type WorkflowStatus = (typeof WORKFLOW_STATUSES)[number]

export const RUN_STATUSES = ['running', 'waiting', 'completed', 'failed', 'cancelled'] as const
export type WorkflowRunStatus = (typeof RUN_STATUSES)[number]
export const OPEN_RUN_STATUSES: readonly WorkflowRunStatus[] = ['running', 'waiting']

export const STEP_STATUSES = ['ok', 'error', 'waiting', 'blocked', 'skipped'] as const
export type WorkflowStepStatus = (typeof STEP_STATUSES)[number]

/** Re-runs a node that took an error exit or failed, after a pause that can grow (infra/docs/plans/WORKFLOWS_UPGRADE.md). */
export interface NodeRetry {
  /** Attempts in all, the first included: 2 to 10. */
  maxAttempts: number
  /** The pause before the second attempt, 1 s to 1 day. */
  delaySeconds: number
  /** 'exponential' doubles the pause after every attempt. */
  backoff: 'fixed' | 'exponential'
}

/** How a node runs, beside what it does (its config). */
export interface NodeSettings {
  retry?: NodeRetry
  /** Longest the node may work before it takes its error exit (or fails the run): 1 to 600 s. Not for waiting nodes. */
  timeoutSeconds?: number
  /** After retries: 'stop' fails the run, 'continue' takes the first regular exit with { error } in the output, 'errorOutput' (default) takes the error exit if the node has one. */
  onError?: NodeOnError
  /** Longest a channel node may stay held back by the dialler (busy phone, caps, program off) before it takes its error exit: 1 to 43200 minutes; default 1440. */
  maxBlockedMinutes?: number
  /** Items engine: an empty output still passes one empty item on. */
  alwaysOutputData?: boolean
  /** Items engine: runs with the first input item only. */
  executeOnce?: boolean
  /** Items engine: a note shown on the canvas under the node. */
  notes?: string
}

export const NODE_ON_ERROR = ['stop', 'continue', 'errorOutput'] as const
export type NodeOnError = (typeof NODE_ON_ERROR)[number]

/** An output kept from a run: test runs take it instead of running the node. */
export interface PinnedOutput {
  port: string
  output: Record<string, unknown>
  /** The run it was taken from. */
  runId?: string
  pinnedAt?: string
}

export interface WorkflowNode {
  id: string
  /** A key of NODE_MANIFEST. */
  type: string
  label?: string
  /** Shape given by the node type's `fields`; string values may hold {{templates}}. */
  config: Record<string, unknown>
  position: { x: number; y: number }
  settings?: NodeSettings
  /** Skipped when a run reaches it: the run goes straight on by its first exit. */
  disabled?: boolean
  pinned?: PinnedOutput
}

/** Per-workflow settings (workflows.settings); a missing key takes the platform default. */
export interface WorkflowSettings {
  /** Days finished runs and their logs are kept; null uses the platform setting. */
  retentionDays?: number | null
  /** An active workflow started for the same contact when a run fails ({{trigger.data.failedRunId}}, error...). */
  errorWorkflowId?: string | null
  /** A bell notification when a run fails. */
  alertOnFailure?: boolean
  /** Runs that may be past their first step at once; more wait their turn. */
  maxConcurrentRuns?: number | null
  /** Runs that may start (take their first step) in any hour; more wait. */
  maxRunsPerHour?: number | null
  /** A run still open this long after it started fails with run_timeout. */
  runTimeoutMinutes?: number | null
  /** {{env.NAME}} in any node. Not for secrets: those are {{secrets.NAME}}. */
  variables?: Record<string, string>
  /** Numbers this workflow treats as tests: their runs skip every limit (window, caps, quotas, dedupe, lead status). */
  testNumbers?: string[]
  /** IANA zone for dates in expressions, schedules and the Date & Time node (n8n's workflow timezone); default Asia/Kolkata. */
  timezone?: string
  /** Items engine: keep run data of successful test runs (n8n saveManualExecutions); default true. */
  saveManualExecutions?: boolean
}

/** main carries the run from a port to the next node; the others attach a sub-node to its parent (from = sub-node). */
export const EDGE_KINDS = ['main', 'agent', 'tool', 'stt', 'tts', 'model', 'memory', 'output'] as const
export type EdgeKind = (typeof EDGE_KINDS)[number]

export interface WorkflowEdge {
  id: string
  from: string
  /** One of the source node's ports ('out' for single-exit nodes); on a sub-node edge, its kind. */
  fromPort: string
  to: string
  /** Items engine: the target's input slot (Merge 'input1', 'input2'); absent = its first. */
  toPort?: string
  /** Absent means main. */
  kind?: EdgeKind
}

export const edgeKind = (e: Pick<WorkflowEdge, 'kind'>): EdgeKind => e.kind ?? 'main'
export const isMainEdge = (e: Pick<WorkflowEdge, 'kind'>): boolean => edgeKind(e) === 'main'

export interface WorkflowGraph {
  /** 'items' runs on the n8n-style items engine (items/engine.ts); absent = the run engine (one subject, one cursor). */
  engine?: 'items'
  /** Items engine: output kept per node for test runs (n8n pinData): node id -> items. */
  pinData?: Record<string, { json: Record<string, unknown>; binary?: Record<string, unknown> }[]>
  nodes: WorkflowNode[]
  edges: WorkflowEdge[]
  /** Sticky notes on the canvas (WP3.3); never run, never part of `nodes`. */
  notes?: StickyNote[]
  /** Builders (infra/docs/plans/WORKFLOW_BUILDER_NODES.md): boxes around nodes that make one thing. Layout only; never run. */
  groups?: NodeGroup[]
}

export const GROUP_COLORS = ['violet', 'blue', 'emerald', 'amber', 'rose', 'slate'] as const
export type GroupColor = (typeof GROUP_COLORS)[number]

/** A builder-level setting: reads and writes one parameter of a node inside it. */
export interface ExposedSetting {
  node: string
  field: string
  label?: string
}

/** A builder: its member nodes are ordinary nodes; the canvas draws a frame around them. */
export interface NodeGroup {
  id: string
  label?: string
  description?: string
  /** Absent: violet. */
  color?: GroupColor
  /** The recipe it was made from (a key of BUILDERS). */
  preset?: string
  exposed?: ExposedSetting[]
  nodes: string[]
}

export interface GraphIssue {
  nodeId: string | null
  field?: string
  message: string
}

export interface GraphValidation {
  ok: boolean
  errors: GraphIssue[]
  warnings: GraphIssue[]
}

export interface WorkflowRow {
  id: string
  tenant_id: string | null
  scope: WorkflowScope
  slug: string
  name: string
  description: string | null
  status: WorkflowStatus
  settings: WorkflowSettings
  /** The editable graph; published as an immutable version. */
  draft_graph: WorkflowGraph
  current_version_id: string | null
  created_by: string | null
  created_at: string
  updated_at: string
  archived_at: string | null
}

export interface WorkflowVersionRow {
  id: string
  workflow_id: string
  version: number
  graph: WorkflowGraph
  validation: GraphValidation
  created_by: string | null
  created_at: string
}

/** What a run can see: `{{input.*}}`, `{{json.*}}`, `{{recipient.*}}`, `{{trigger.*}}`, `{{vars.*}}`, `{{nodes.<id>.*}}`. */
export interface RunContext {
  /** `node`: the trigger that fired, when an items graph has several. */
  trigger: { kind: string; data: Record<string, unknown>; node?: string }
  vars: Record<string, unknown>
  nodes: Record<string, unknown>
  /** The node whose exit led to the current one: `{{json.*}}` is its output. */
  prev?: string | null
  /** What an End node handed back (`NodeResult` end `result`); the workflow.finished event carries it to a waiting parent. */
  result?: Record<string, unknown>
}

export interface WaitSpec {
  /** A WorkflowEventKind. */
  event: WorkflowEventKind
  /** Further events that also resume it (wait.any listens for several); `event` is the first. */
  events?: WorkflowEventKind[]
  /** Every key must equal the event's data at that key (e.g. { callId }). */
  match: Record<string, unknown>
  nodeId: string
  timeoutAt: string | null
  /** ISO start of the advance that parked: an event created at or after it satisfies this wait (the inbox reads it). */
  since?: string
  /** One-run events: among the waits an event matches, one whose entry here equals the event's data (lists: any of) goes before newer ones; an earlier entry first. */
  prefer?: Record<string, unknown>[]
}

export interface RunAnnotation {
  note?: string
  tags?: string[]
  by: string
  at: string
}

export interface WorkflowRunRow {
  id: string
  workflow_id: string
  version_id: string
  subject_type: SubjectType
  /** Null only for subject_type 'none'. */
  subject_id: string | null
  status: WorkflowRunStatus
  current_node_id: string | null
  context: RunContext
  wait: WaitSpec | null
  /** When a delay ends or a wait times out; the cron advances runs whose wake_at has passed. */
  wake_at: string | null
  source: string
  source_ref: string | null
  outcome: string | null
  error: string | null
  steps: number
  started_at: string
  updated_at: string
  finished_at: string | null
  execution_id: string | null
  /** Started by a test execution: pinned outputs apply. */
  is_test: boolean
  /** A dry run sends nothing: channel nodes render what they would send (WP3.2). */
  is_dry?: boolean
  /** The run this one re-runs. */
  parent_run_id: string | null
  /** WP3.4: a note and tags on the run; an annotated run is kept past retention. */
  annotation?: RunAnnotation | null
  /** WP3.4: searchable key-values saved by run.meta nodes. */
  meta?: Record<string, string> | null
  /** When it took its first step, past the workflow's concurrency and rate limits. */
  admitted_at: string | null
  /** Fencing token of the advancer that claimed the run; set by claim(), carried by every write of that advance. */
  lease_token?: string | null
  /** Consecutive advances that threw; 5 fails the run. */
  advance_errors?: number
}

export interface WorkflowStepRow {
  id: string
  run_id: string
  node_id: string
  node_type: string
  status: WorkflowStepStatus
  port: string | null
  input: Record<string, unknown> | null
  output: Record<string, unknown> | null
  error: string | null
  started_at: string
  finished_at: string | null
  /** The run's step count when the node ran: log lines carry the same number. */
  seq: number | null
  /** 1, then 2.. for retries. */
  attempt: number
  /** The parallel branch that ran it (workflow_run_branches.id); null outside a fork. */
  branch_id?: string | null
}

export const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const
export type LogLevel = (typeof LOG_LEVELS)[number]
export const LOG_KINDS = ['run', 'node', 'branch', 'http', 'tool', 'event', 'message', 'wait', 'retry', 'admission', 'error', 'log', 'call'] as const
export type LogKind = (typeof LOG_KINDS)[number]

/** One line of a run's log (workflow_run_logs). */
export interface WorkflowRunLogRow {
  id: string
  run_id: string
  seq: number | null
  node_id: string | null
  level: LogLevel
  kind: LogKind
  message: string
  data: unknown
  duration_ms: number | null
  created_at: string
}

/** The platform's workflow settings (workflow_settings, one row). */
export interface WorkflowGlobalSettings {
  retentionDays: number
  alertOnFailure: boolean
  /** Runs when any workflow's run fails and that workflow names none of its own. */
  errorWorkflowId: string | null
  lastCleanupAt: string | null
  lastCleanup: { runs: number; executions: number; at: string } | null
  updatedBy: string | null
  updatedAt: string | null
}

export const WORKFLOW_EVENT_KINDS = ['whatsapp.reply', 'call.ended', 'call.ringback', 'call.event', 'call.incoming', 'site.ready', 'site.published', 'agent.finished', 'webhook', 'workflow.finished', 'approval.decided', 'contact.stopped', 'message.failed', 'custom'] as const
export type WorkflowEventKind = (typeof WORKFLOW_EVENT_KINDS)[number]

export interface WorkflowEvent {
  kind: WorkflowEventKind
  /** Outreach callers pass 'contact' and the outreach_contacts id. */
  subjectType: SubjectType
  subjectId: string | null
  data: Record<string, unknown>
  at?: string
  /** A provider's id for the event; the same key is delivered once (the inbox ignores a repeat). */
  dedupeKey?: string
}

/** What a node's executor returns; the engine records a step and moves on. */
export type NodeResult =
  | { kind: 'next'; port: string; output?: Record<string, unknown>; /** Merged into the run's {{vars.*}} (the Set node). */ vars?: Record<string, unknown>; /** Fills run inputs that are still empty ({{input.*}}): what a trigger read out of the notes. */ input?: Record<string, unknown> }
  | { kind: 'wait'; wait: Omit<WaitSpec, 'nodeId'>; output?: Record<string, unknown> }
  | { kind: 'delay'; until: string; blocked?: boolean; reason?: string; heldBy?: Record<string, unknown> }
  | { kind: 'end'; outcome: string; output?: Record<string, unknown>; /** Stored as the run's context.result. */ result?: Record<string, unknown> }
  | { kind: 'fail'; error: string }

/** Per advance and per run, so a cycle in a graph can't spin forever. */
export const MAX_STEPS_PER_ADVANCE = 25
export const MAX_STEPS_PER_RUN = 200

// ---- additions used by store.ts, runs.ts and the API ----

export const RUN_SOURCES = ['manual', 'list', 'event', 'webhook', 'test', 'schedule', 'message'] as const
export type WorkflowRunSource = (typeof RUN_SOURCES)[number]

/** Who did it, for audit events: the admin's id (or null) and a label. */
export interface WorkflowActor {
  id: string | null
  label: string
}

export interface WorkflowRowFull extends WorkflowRow {
  webhook_token_hash: string | null
}
