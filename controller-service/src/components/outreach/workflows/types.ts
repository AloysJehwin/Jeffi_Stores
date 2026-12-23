import type { GraphValidation, WorkflowGraph, WorkflowRow, WorkflowRunRow, WorkflowStatus, WorkflowStepRow, WorkflowVersionRow } from '@controller/lib/outreach/workflows/types'
import type { WorkflowInput } from '@controller/lib/outreach/workflows/inputs'
import type { TemplateSlots } from '@controller/lib/outreach/workflows/message-checks'
import type { WaApprovals } from '@controller/lib/outreach/workflows/approval-checks'

export const WF_API = '/api/admin/ecom/outreach/workflows'

export type WorkflowItem = Omit<WorkflowRow, 'draft_graph'> & {
  scope?: string
  draft_graph?: WorkflowGraph
  /** listWorkflows (store.ts WorkflowSummary): runs by status, finished today, the draft's trigger type. */
  runs?: Partial<Record<'running' | 'waiting' | 'completed' | 'failed' | 'cancelled', number>>
  today?: { completed: number; failed: number }
  trigger?: string | null
  published?: boolean
}

export interface WorkflowDetail {
  workflow: WorkflowRow
  versions: WorkflowVersionRow[]
  validation?: GraphValidation
}

export interface WorkflowTemplate {
  key: string
  name: string
  description: string
  graph: WorkflowGraph
}

export interface Options {
  agents: { id: string; slug?: string; title: string; description?: string | null; status: string; audience?: string }[]
  workflows?: { id: string; name: string; status: string; published?: boolean; /** Declared by its published trigger.workflow node. */ inputs?: WorkflowInput[] }[]
  lists: { id: string; name: string; program?: string }[]
  /** Approved ones first; `approved: false` still lists a template Meta has not signed off. */
  whatsappTemplates: { slug: string; name: string; approved?: boolean }[]
  smsTemplates: { slug: string; name: string }[]
  /** The standard templates' values, so a template step left half filled is flagged while editing. */
  templateSlots?: TemplateSlots
  /** The sending numbers and where each WhatsApp template is approved, so a send that would fail is flagged while editing. */
  waApprovals?: WaApprovals
  /** WP4.1: connections for http.request (names and kinds only). */
  connections?: { id: string; name: string; kind: string }[]
  tools: { name: string; effect?: string; group?: string }[]
}

export const EMPTY_OPTIONS: Options = { agents: [], workflows: [], lists: [], whatsappTemplates: [], smsTemplates: [], tools: [] }

/** runs.ts listRuns: the subject's label and, for a contact, its name and masked phone. */
export type RunListRow = WorkflowRunRow & { subject?: { type: string; id: string | null; label: string }; contact?: { id: string; name: string | null; phone: string } }
export interface RunDetail {
  run: WorkflowRunRow
  steps: WorkflowStepRow[]
  subject?: { type: string; id: string | null; label?: string | null } | null
  /** Only when the subject is a contact; the phone is masked. */
  contact?: { id?: string; phone?: string | null; name?: string | null; business_name?: string | null; status?: string; kind?: string } | null
  /** runs.ts getRun: the workflow, the version the run used (its graph) and the version published now. */
  workflow?: { id: string; name: string; version: number; graph: WorkflowGraph; currentVersion: number | null }
  execution?: { id: string; mode: string; status: string } | null
  parent?: { id: string; status: string; started_at: string } | null
  reruns?: { id: string; status: string; started_at: string }[]
}

/** GET /workflows/runs (runs.ts searchRuns): every workflow's runs. */
export type RunSearchRow = RunListRow & { workflow_name: string }

export type { WorkflowRunLogRow, WorkflowGlobalSettings, WorkflowSettings, NodeSettings, PinnedOutput } from '@controller/lib/outreach/workflows/types'

export const runPath = (runId: string) => `/workflows/runs/${runId}`
export const executionPath = (executionId: string) => `/workflows/executions/${executionId}`

export const WF_STATUS_LABEL: Record<WorkflowStatus, string> = { draft: 'Draft', active: 'Active', paused: 'Paused' }
export const WF_STATUS_TONE: Record<WorkflowStatus, 'muted' | 'green' | 'amber'> = { draft: 'muted', active: 'green', paused: 'amber' }

/** Where a workflow stands, as one label: never published is a draft; a published one is active, paused or not switched on yet. */
export function workflowState(status: WorkflowStatus, published: boolean): { label: string; tone: 'muted' | 'green' | 'amber' } {
  if (!published) return { label: 'Draft', tone: 'muted' }
  if (status === 'active') return { label: 'Active', tone: 'green' }
  if (status === 'paused') return { label: 'Paused', tone: 'amber' }
  return { label: 'Not active', tone: 'muted' }
}

/** JSON with object keys sorted: Postgres jsonb reorders keys, so plain JSON.stringify would see a change where there is none. */
export const stableJson = (v: unknown): string =>
  JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(k => [k, (x as Record<string, unknown>)[k]])) : x))
export const RUN_STATUS_TONE: Record<string, 'blue' | 'amber' | 'green' | 'red' | 'muted'> = { running: 'blue', waiting: 'amber', completed: 'green', failed: 'red', cancelled: 'muted' }
