import { vi } from 'vitest'

// Shared data for the issue view tests.

export const json = (ok: boolean, body: unknown = {}, status = ok ? 200 : 400) => ({ ok, status, json: async () => body })

export const status = (id: string, name: string, category: string, wipLimit: number | null = null) => ({ id, key: null, name, category, position: 0, wipLimit, color: null })

export const project = (over: Record<string, unknown> = {}) => ({
  id: 'p1',
  key: 'OPS',
  name: 'Operations',
  description: null,
  leadId: null,
  defaultAssigneeId: null,
  isDefault: true,
  archivedAt: null,
  statuses: [status('todo', 'To do', 'todo'), status('doing', 'Doing', 'in_progress', 1), status('done', 'Done', 'done')],
  transitions: {},
  components: [{ id: 'c1', name: 'Packing', description: null, leadId: null }],
  ...over,
})

export const card = (over: Record<string, unknown> = {}) => ({
  id: 'k1',
  key: 'OPS-2',
  projectId: 'p1',
  number: 2,
  type: 'subtask',
  title: 'Print label',
  statusId: 'todo',
  statusCategory: 'todo',
  priority: 'medium',
  assignee: null,
  parentId: 'i1',
  parentKey: 'OPS-1',
  sprintId: null,
  rank: 1,
  labels: [],
  dueDate: null,
  storyPoints: null,
  subtasks: { total: 0, done: 0 },
  commentCount: 0,
  customer: null,
  autoCreated: false,
  sourceKind: null,
  updatedAt: '2026-06-01T00:00:00Z',
  ...over,
})

export const issue = (over: Record<string, unknown> = {}) => ({
  ...card({ id: 'i1', key: 'OPS-1', number: 1, type: 'task', title: 'Pack the Diwali orders', parentId: null, parentKey: null, sprintId: 'sp1' }),
  description: 'Use the gift boxes',
  resolution: null,
  reporter: { id: 'u2', name: 'Ravi' },
  assignee: { id: 'u1', name: 'Asha' },
  componentIds: [],
  startDate: null,
  dueAt: null,
  estimateMinutes: 240,
  remainingMinutes: 120,
  spentMinutes: 120,
  records: [],
  children: [],
  links: [],
  watchers: [],
  watching: false,
  completedAt: null,
  createdAt: '2026-06-01T00:00:00Z',
  status: 'pending',
  labels: ['festive'],
  ...over,
})

export const sprint = { id: 'sp1', projectId: 'p1', name: 'Sprint 4', goal: null, state: 'active', startDate: null, endDate: null, startedAt: null, completedAt: null }
export const people = [
  { id: 'u1', name: 'Asha' },
  { id: 'u2', name: 'Ravi' },
]

/** A control object as useIssue hands it to the pieces. */
export const control = (over: Record<string, unknown> = {}) => ({
  issue: issue(),
  project: project(),
  sprints: [sprint],
  people,
  me: 'u1',
  canWrite: true,
  patch: vi.fn(async () => true),
  update: vi.fn(),
  reload: vi.fn(async () => {}),
  openIssue: vi.fn(),
  ...over,
})
