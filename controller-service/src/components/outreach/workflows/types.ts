import type { GraphValidation, WorkflowGraph, WorkflowRow, WorkflowRunRow, WorkflowStatus, WorkflowStepRow, WorkflowVersionRow } from '@controller/lib/outreach/workflows/types'

export const WF_API = '/api/admin/ecom/outreach/workflows'

export type Audience = 'lead' | 'shopper'

export type WorkflowItem = Omit<WorkflowRow, 'draft_graph'> & {
  audience?: Audience
  scope?: string
  draft_graph?: WorkflowGraph
  /** listWorkflows (store.ts WorkflowSummary): runs by status, finished today, the draft's trigger type. */
  runs?: Partial<Record<'running' | 'waiting' | 'completed' | 'failed' | 'cancelled', number>>
  today?: { completed: number; failed: number }
  trigger?: string | null
  published?: boolean
}

export interface WorkflowDetail {
  workflow: WorkflowRow & { audience?: Audience }
  versions: WorkflowVersionRow[]
  validation?: GraphValidation
}

export interface WorkflowTemplate {
  key: string
  name: string
  description: string
  audience: Audience
  graph: WorkflowGraph
}

export interface Options {
  agents: { id: string; title: string; status: string; audience: string }[]
  lists: { id: string; name: string; program?: string }[]
  whatsappTemplates: { slug: string; name: string }[]
  smsTemplates: { slug: string; name: string }[]
  tools: { name: string; effect?: string; group?: string }[]
}

export const EMPTY_OPTIONS: Options = { agents: [], lists: [], whatsappTemplates: [], smsTemplates: [], tools: [] }

/** runs.ts listRuns: the subject's label and, for a contact, its name and masked phone. */
export type RunListRow = WorkflowRunRow & { subject?: { type: string; id: string | null; label: string }; contact?: { id: string; name: string | null; phone: string } }
export interface RunDetail {
  run: WorkflowRunRow
  steps: WorkflowStepRow[]
  subject?: { type: string; id: string | null; label?: string | null } | null
  /** Only when the subject is a contact; the phone is masked. */
  contact?: { phone?: string | null; name?: string | null; business_name?: string | null } | null
}

export const WF_STATUS_LABEL: Record<WorkflowStatus, string> = { draft: 'Draft', active: 'Active', paused: 'Paused' }
export const WF_STATUS_TONE: Record<WorkflowStatus, 'muted' | 'green' | 'amber'> = { draft: 'muted', active: 'green', paused: 'amber' }
export const RUN_STATUS_TONE: Record<string, 'blue' | 'amber' | 'green' | 'red' | 'muted'> = { running: 'blue', waiting: 'amber', completed: 'green', failed: 'red', cancelled: 'muted' }
