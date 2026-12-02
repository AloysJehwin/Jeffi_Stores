// Outreach workflows: n8n-style graphs of typed nodes. Shared by the engine, the API and the canvas, so this file and
// node-manifest.ts import nothing at runtime. Design: docs/plans/OUTREACH_WORKFLOWS.md.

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

export interface WorkflowNode {
  id: string
  /** A key of NODE_MANIFEST. */
  type: string
  label?: string
  /** Shape given by the node type's `fields`; string values may hold {{templates}}. */
  config: Record<string, unknown>
  position: { x: number; y: number }
}

export interface WorkflowEdge {
  id: string
  from: string
  /** One of the source node's ports ('out' for single-exit nodes). */
  fromPort: string
  to: string
}

export interface WorkflowGraph {
  nodes: WorkflowNode[]
  edges: WorkflowEdge[]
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

/** What a run can see: `{{contact.*}}`, `{{trigger.*}}`, `{{vars.*}}`, `{{nodes.<id>.*}}`. */
export interface RunContext {
  trigger: { kind: string; data: Record<string, unknown> }
  vars: Record<string, unknown>
  nodes: Record<string, unknown>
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
}

export const WORKFLOW_EVENT_KINDS = ['whatsapp.reply', 'call.ended', 'site.ready', 'site.published', 'agent.finished', 'webhook', 'workflow.finished', 'approval.decided', 'custom'] as const
export type WorkflowEventKind = (typeof WORKFLOW_EVENT_KINDS)[number]

export interface WorkflowEvent {
  kind: WorkflowEventKind
  /** Outreach callers pass 'contact' and the outreach_contacts id. */
  subjectType: SubjectType
  subjectId: string | null
  data: Record<string, unknown>
  at?: string
}

/** What a node's executor returns; the engine records a step and moves on. */
export type NodeResult =
  | { kind: 'next'; port: string; output?: Record<string, unknown>; /** Merged into the run's {{vars.*}} (the Set node). */ vars?: Record<string, unknown> }
  | { kind: 'wait'; wait: Omit<WaitSpec, 'nodeId'>; output?: Record<string, unknown> }
  | { kind: 'delay'; until: string; blocked?: boolean; reason?: string }
  | { kind: 'end'; outcome: string; output?: Record<string, unknown> }
  | { kind: 'fail'; error: string }

/** Per advance and per run, so a cycle in a graph can't spin forever. */
export const MAX_STEPS_PER_ADVANCE = 25
export const MAX_STEPS_PER_RUN = 200

// ---- additions used by store.ts, runs.ts and the API ----

export const WORKFLOW_AUDIENCES = ['lead', 'shopper', 'owner'] as const
export type WorkflowAudience = (typeof WORKFLOW_AUDIENCES)[number]

export const RUN_SOURCES = ['manual', 'list', 'event', 'webhook', 'test'] as const
export type WorkflowRunSource = (typeof RUN_SOURCES)[number]

/** Who did it, for audit events: the admin's id (or null) and a label. */
export interface WorkflowActor {
  id: string | null
  label: string
}

export interface WorkflowRowFull extends WorkflowRow {
  /** Scope 'outreach' only; null for other scopes. */
  audience: WorkflowAudience | null
  webhook_token_hash: string | null
}
