import { z } from 'zod'
import { BULK_ACTIONS, ISSUE_TYPES, LINK_KINDS, PRIORITIES, RESOLUTIONS, STATUS_CATEGORIES, SWIMLANES, DASHBOARD_GADGETS, TASK_RECORD_KINDS } from './types'

// Request bodies of the tasks routes. A message naming an api.* key is shown translated (see parseData).

export const uuid = z.string().uuid()
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const minutes = z.number().int().min(0).max(1_000_000)
const text = (max: number) => z.string().max(max)

export const RecordRefSchema = z.object({ kind: z.enum([...TASK_RECORD_KINDS, 'customer']), id: uuid })

export const IssueInputSchema = z.object({
  projectId: uuid.optional(),
  type: z.enum(ISSUE_TYPES).optional(),
  title: z.string().trim().min(1, 'titleRequired').max(255).optional(),
  description: text(50_000).nullable().optional(),
  statusId: uuid.optional(),
  priority: z.enum(PRIORITIES).optional(),
  assigneeId: uuid.nullable().optional(),
  parentId: uuid.nullable().optional(),
  sprintId: uuid.nullable().optional(),
  labels: z.array(text(50)).max(20).optional(),
  componentIds: z.array(uuid).max(20).optional(),
  dueDate: day.nullable().optional(),
  dueAt: z.string().datetime({ offset: true }).nullable().optional(),
  startDate: day.nullable().optional(),
  estimateMinutes: minutes.nullable().optional(),
  remainingMinutes: minutes.nullable().optional(),
  storyPoints: z.number().min(0).max(9999).nullable().optional(),
  customerId: uuid.nullable().optional(),
  resolution: z.enum(RESOLUTIONS).nullable().optional(),
})

export const IssueCreateSchema = IssueInputSchema.extend({
  title: z.string({ message: 'titleRequired' }).trim().min(1, 'titleRequired').max(255),
  records: z.array(RecordRefSchema).max(10).optional(),
})

export const MoveSchema = z.object({
  statusId: uuid.optional(),
  sprintId: uuid.nullable().optional(),
  beforeId: uuid.nullable().optional(),
  afterId: uuid.nullable().optional(),
  force: z.boolean().optional(),
})

export const BulkSchema = z.object({
  ids: z.array(uuid).min(1, 'bulkEmpty').max(200),
  action: z.enum(BULK_ACTIONS),
  value: z.union([z.string().max(100), z.array(text(50)).max(20), z.null()]).optional(),
})

export const ProjectCreateSchema = z.object({
  key: z.string().trim().min(2, 'projectKeyInvalid').max(10, 'projectKeyInvalid'),
  name: z.string().trim().min(1).max(120),
  description: text(5000).nullable().optional(),
  leadId: uuid.nullable().optional(),
  defaultAssigneeId: uuid.nullable().optional(),
})

export const ProjectPatchSchema = z.object({
  name: z.string().trim().max(120).nullable().optional(),
  description: text(5000).nullable().optional(),
  leadId: uuid.nullable().optional(),
  defaultAssigneeId: uuid.nullable().optional(),
  archived: z.boolean().optional(),
  isDefault: z.literal(true).optional(),
})

export const WorkflowSchema = z.object({
  statuses: z
    .array(
      z.object({
        id: z.string().max(64).optional(),
        tempId: z.string().max(64).optional(),
        key: z.string().max(32).nullable().optional(),
        name: z.string().trim().max(60).nullable().optional(),
        category: z.enum(STATUS_CATEGORIES),
        wipLimit: z.number().int().min(1).max(999).nullable().optional(),
        color: z.string().max(20).nullable().optional(),
      })
    )
    .min(2, 'workflowNeedsTodoDone')
    .max(20),
  transitions: z.record(z.string().max(64), z.array(z.string().max(64)).max(20)).default({}),
  moveTo: z.record(z.string().max(64), z.string().max(64)).optional(),
})

export const ComponentCreateSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: text(2000).nullable().optional(),
  leadId: uuid.nullable().optional(),
})

export const ComponentPatchSchema = ComponentCreateSchema.partial()

export const SprintCreateSchema = z.object({
  name: z.string().trim().max(120).optional(),
  goal: text(2000).nullable().optional(),
  startDate: day.nullable().optional(),
  endDate: day.nullable().optional(),
})

export const SprintPatchSchema = SprintCreateSchema

export const SprintStartSchema = z.object({ startDate: day, endDate: day, goal: text(2000).nullable().optional() }).refine(v => v.endDate >= v.startDate, { message: 'sprintDates' })

export const SprintCompleteSchema = z.object({ moveTo: z.union([z.literal('backlog'), z.literal('new'), uuid]).default('backlog') })

export const CommentSchema = z.object({
  body: z.string().trim().min(1, 'commentEmpty').max(20_000),
  mentions: z.array(uuid).max(50).optional(),
})

export const LinkSchema = z.object({
  kind: z.enum(LINK_KINDS),
  toRef: z.string().trim().min(1).max(64),
  direction: z.enum(['outward', 'inward']).optional(),
})

export const WorklogSchema = z.object({
  minutes: z.number().int().min(1).max(100_000),
  startedAt: z.string().datetime({ offset: true }).nullable().optional(),
  note: text(2000).nullable().optional(),
  remainingMinutes: minutes.nullable().optional(),
})

export const ReminderSchema = z.object({
  remindAt: z.string().datetime({ offset: true }),
  note: text(255).nullable().optional(),
})

export const PreferencesSchema = z.object({
  emailAssign: z.boolean().optional(),
  emailMention: z.boolean().optional(),
  emailComment: z.boolean().optional(),
  emailStatus: z.boolean().optional(),
  emailDue: z.boolean().optional(),
  digest: z.boolean().optional(),
  digestHour: z.number().int().min(0).max(23).optional(),
  dashboard: z
    .object({
      gadgets: z.array(z.enum(DASHBOARD_GADGETS)).max(20).optional(),
      projectId: uuid.nullable().optional(),
      days: z.union([z.literal(7), z.literal(30), z.literal(90)]).optional(),
    })
    .optional(),
  board: z
    .object({ swimlane: z.enum(SWIMLANES).optional(), projectId: uuid.nullable().optional(), quickFilters: z.array(z.string().max(64)).max(20).optional() })
    .optional(),
})
