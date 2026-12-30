// Task tracker shapes and constants shared by server and client (no server imports).

export const ISSUE_TYPES = ['task', 'bug', 'story', 'epic', 'subtask'] as const
export type IssueType = (typeof ISSUE_TYPES)[number]

export const PRIORITIES = ['urgent', 'high', 'medium', 'low'] as const
export type Priority = (typeof PRIORITIES)[number]

export const STATUS_CATEGORIES = ['todo', 'in_progress', 'done'] as const
export type StatusCategory = (typeof STATUS_CATEGORIES)[number]

/** Built-in workflow status keys; a project's own statuses have key null and a name. */
export const BUILTIN_STATUS_KEYS = ['todo', 'in_progress', 'review', 'done'] as const

/** The pre-workflow status column, still written by auto-tasks and the customer page. */
export const LEGACY_STATUSES = ['pending', 'in_progress', 'completed', 'cancelled'] as const
export type LegacyStatus = (typeof LEGACY_STATUSES)[number]

export const RESOLUTIONS = ['done', 'wont_do', 'duplicate'] as const
export type Resolution = (typeof RESOLUTIONS)[number]

export const LINK_KINDS = ['blocks', 'relates', 'duplicates', 'clones'] as const
export type LinkKind = (typeof LINK_KINDS)[number]

export const SPRINT_STATES = ['planned', 'active', 'closed'] as const
export type SprintState = (typeof SPRINT_STATES)[number]

/** Store records an issue can link to (task_records.kind); a customer is tasks.user_id. */
export const TASK_RECORD_KINDS = [
  'order', 'invoice', 'quotation', 'product', 'variant', 'purchase_order', 'supplier', 'return',
  'replacement', 'shipment', 'cash_sale', 'pickup', 'rfq', 'enquiry', 'coupon', 'review', 'subscription',
  'brand', 'category',
] as const
export type TaskRecordKind = (typeof TASK_RECORD_KINDS)[number]

export const SWIMLANES = ['none', 'assignee', 'epic', 'priority'] as const
export type Swimlane = (typeof SWIMLANES)[number]

export const DASHBOARD_GADGETS = [
  'assigned', 'due', 'created_resolved', 'burndown', 'workload', 'status_pie', 'activity',
] as const
export type DashboardGadget = (typeof DASHBOARD_GADGETS)[number]

/** Issue reference in URLs and text: OPS-42. */
export const ISSUE_KEY_RE = /^([A-Z][A-Z0-9]{1,9})-(\d{1,9})$/
export const PROJECT_KEY_RE = /^[A-Z][A-Z0-9]{1,9}$/
export const issueKey = (projectKey: string, number: number) => `${projectKey}-${number}`

export interface Person {
  id: string
  name: string
}

export interface TaskStatus {
  id: string
  key: string | null
  /** Null for a built-in status: the UI names it by key in the viewer's language. */
  name: string | null
  category: StatusCategory
  position: number
  wipLimit: number | null
  color: string | null
}

export interface TaskComponent {
  id: string
  name: string
  description: string | null
  leadId: string | null
}

export interface TaskProject {
  id: string
  key: string
  /** Null for the default project: the UI names it in the viewer's language. */
  name: string | null
  description: string | null
  leadId: string | null
  defaultAssigneeId: string | null
  isDefault: boolean
  archivedAt: string | null
  statuses: TaskStatus[]
  /** from status id -> allowed target ids; a status missing here may move anywhere. */
  transitions: Record<string, string[]>
  components: TaskComponent[]
}

export interface Sprint {
  id: string
  projectId: string
  name: string
  goal: string | null
  state: SprintState
  startDate: string | null
  endDate: string | null
  startedAt: string | null
  completedAt: string | null
}

export interface TaskRecordRef {
  kind: TaskRecordKind
  id: string
  /** Human label (order number, invoice number, product name); null when the record is gone. */
  label: string | null
  href: string | null
}

/** One issue as boards, lists and the backlog show it. */
export interface IssueCard {
  id: string
  key: string
  projectId: string
  number: number
  type: IssueType
  title: string
  statusId: string | null
  statusCategory: StatusCategory
  priority: Priority
  assignee: Person | null
  parentId: string | null
  parentKey: string | null
  sprintId: string | null
  rank: number
  labels: string[]
  dueDate: string | null
  storyPoints: number | null
  subtasks: { total: number; done: number }
  commentCount: number
  /** Linked customer (tasks.user_id), name only. */
  customer: Person | null
  autoCreated: boolean
  sourceKind: string | null
  updatedAt: string
}

/** Full issue for the side panel and page. */
export interface Issue extends IssueCard {
  description: string | null
  resolution: Resolution | null
  reporter: Person | null
  componentIds: string[]
  startDate: string | null
  dueAt: string | null
  estimateMinutes: number | null
  remainingMinutes: number | null
  spentMinutes: number
  records: TaskRecordRef[]
  children: IssueCard[]
  links: IssueLink[]
  watchers: Person[]
  watching: boolean
  completedAt: string | null
  createdAt: string
  /** The legacy status column, for callers that still read it. */
  status: LegacyStatus
}

export interface IssueLink {
  id: string
  kind: LinkKind
  /** outward: this issue blocks/relates/duplicates/clones the other; inward: the other does it to this one. */
  direction: 'outward' | 'inward'
  issue: Pick<IssueCard, 'id' | 'key' | 'title' | 'type' | 'statusCategory' | 'priority'>
}

export interface Comment {
  id: string
  author: Person | null
  body: string
  mentions: string[]
  editedAt: string | null
  createdAt: string
  attachments: Attachment[]
}

export interface Attachment {
  id: string
  name: string
  contentType: string | null
  sizeBytes: number | null
  uploadedBy: Person | null
  commentId: string | null
  createdAt: string
}

export interface Worklog {
  id: string
  admin: Person | null
  minutes: number
  startedAt: string
  note: string | null
  createdAt: string
}

export type ActivityKind = 'created' | 'field' | 'comment' | 'attachment' | 'link' | 'worklog' | 'record' | 'watcher'

export interface ActivityEntry {
  id: string
  taskId: string
  issueKey: string
  issueTitle: string
  actor: Person | null
  kind: ActivityKind
  field: string | null
  oldValue: string | null
  newValue: string | null
  meta: Record<string, unknown>
  createdAt: string
}

export interface Reminder {
  id: string
  taskId: string
  remindAt: string
  note: string | null
  sentAt: string | null
}

export interface TaskPreferences {
  emailAssign: boolean
  emailMention: boolean
  emailComment: boolean
  emailStatus: boolean
  emailDue: boolean
  digest: boolean
  digestHour: number
  dashboard: DashboardConfig
  board: BoardConfig
}

export interface DashboardConfig {
  gadgets?: DashboardGadget[]
  projectId?: string | null
  days?: 7 | 30 | 90
}

export interface BoardConfig {
  swimlane?: Swimlane
  projectId?: string | null
  quickFilters?: string[]
}

/** Fields a create or patch may set. Dates are YYYY-MM-DD; dueAt is an ISO instant. */
export interface IssueInput {
  projectId?: string
  type?: IssueType
  title?: string
  description?: string | null
  statusId?: string
  priority?: Priority
  assigneeId?: string | null
  parentId?: string | null
  sprintId?: string | null
  labels?: string[]
  componentIds?: string[]
  dueDate?: string | null
  dueAt?: string | null
  startDate?: string | null
  estimateMinutes?: number | null
  remainingMinutes?: number | null
  storyPoints?: number | null
  customerId?: string | null
  resolution?: Resolution | null
}

export interface BoardColumn {
  status: TaskStatus
  issues: IssueCard[]
  /** All issues in the column, filters aside (WIP limits count these). */
  total: number
}

export interface BoardPayload {
  project: TaskProject
  sprint: Sprint | null
  columns: BoardColumn[]
  people: Person[]
  epics: Pick<IssueCard, 'id' | 'key' | 'title'>[]
}

export interface BacklogPayload {
  project: TaskProject
  sprints: (Sprint & { issues: IssueCard[] })[]
  backlog: IssueCard[]
  people: Person[]
}

/** Board move: new status and/or sprint, placed between two neighbours (either may be absent). */
export interface MoveInput {
  statusId?: string
  sprintId?: string | null
  beforeId?: string | null
  afterId?: string | null
}

export interface DashboardPayload {
  assigned: IssueCard[]
  dueSoon: IssueCard[]
  overdue: IssueCard[]
  /** One point per day over the window. */
  createdResolved: { date: string; created: number; resolved: number }[]
  burndown: { sprint: Sprint; points: { date: string; remaining: number; ideal: number }[] } | null
  workload: { assignee: Person | null; open: number; overdue: number }[]
  statusPie: { category: StatusCategory; count: number }[]
  activity: ActivityEntry[]
}

export const BULK_ACTIONS = ['assign', 'status', 'priority', 'sprint', 'labels_add', 'labels_remove', 'delete'] as const
export type BulkAction = (typeof BULK_ACTIONS)[number]
