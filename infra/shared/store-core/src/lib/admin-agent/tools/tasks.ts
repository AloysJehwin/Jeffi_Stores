import { queryMany } from '@/lib/shared/db'
import { getIssue } from '@/lib/tasks/issues'
import { listComments } from '@/lib/tasks/comments'
import { listActivity } from '@/lib/tasks/activity'
import { listPeople } from '@/lib/tasks/lookup'
import { listProjects } from '@/lib/tasks/projects'
import { listSprints } from '@/lib/tasks/sprints'
import { getBoard } from '@/lib/tasks/board'
import { issuesForRecord } from '@/lib/tasks/records'
import { ISSUE_TYPES, PRIORITIES } from '@/lib/tasks/types'
import type { ToolDef } from '../tools'
import { RECORD_KIND_LIST, oneOf, resolvePerson, run, statusLabel, str, viewerOf } from './task-helpers'
import { TASK_PROPOSAL_TOOLS } from './task-proposals'

export { minutesOf } from './task-helpers'

// The task tracker for the agent: reads go through the tasks library as the chatting admin; every change is
// a proposal whose approved action calls the tracker's own API with the approver's session.

export const TASK_TOOLS: ToolDef[] = [
  {
    name: 'search_tasks',
    description:
      'Find tasks (issues such as OPS-42) by text, assignee ("me", an admin id or name, "unassigned"), status ("open", "todo", "in_progress", "done", or a status name), project key, type, priority, label, due ("overdue", "today", "week", "none") or sprint ("active"). Newest first.',
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string', description: 'Words in the key or title.' },
        assignee: { type: 'string' },
        status: { type: 'string' },
        project: { type: 'string', description: 'Project key, e.g. OPS.' },
        type: { type: 'string', description: ISSUE_TYPES.join(' | ') },
        priority: { type: 'string', description: PRIORITIES.join(' | ') },
        label: { type: 'string' },
        due: { type: 'string' },
        sprint: { type: 'string', description: '"active" or a sprint id.' },
        limit: { type: 'number', description: 'Default 25, max 100.' },
      },
    },
    mutating: false,
    handler: async (input, actor) =>
      run(async () => {
        const where: string[] = []
        const args: unknown[] = []
        const arg = (v: unknown) => `$${args.push(v)}`
        const q = str(input.q)
        if (q) where.push(`((p.key || '-' || t.number) ILIKE ${arg(`%${q}%`)} OR t.title ILIKE $${args.length})`)
        const who = str(input.assignee)
        if (who === 'unassigned' || who === 'none') where.push('t.assigned_to IS NULL')
        else if (who) where.push(`t.assigned_to = ${arg((await resolvePerson(who, actor))?.id)}::uuid`)
        const status = str(input.status).toLowerCase().replace(/[\s-]+/g, '_') || 'open'
        if (status === 'open') where.push(`s.category <> 'done'`)
        else if (status === 'todo' || status === 'in_progress' || status === 'done') where.push(`s.category = ${arg(status)}`)
        else if (status !== 'all') where.push(`(s.key = ${arg(status)} OR lower(s.name) = lower(${arg(str(input.status))}))`)
        if (str(input.project)) where.push(`p.key = ${arg(str(input.project).toUpperCase())}`)
        const type = oneOf(input.type, ISSUE_TYPES, 'type')
        if (type) where.push(`t.type = ${arg(type)}`)
        const priority = oneOf(input.priority, PRIORITIES, 'priority')
        if (priority) where.push(`t.priority = ${arg(priority)}`)
        if (str(input.label)) where.push(`${arg(str(input.label))} = ANY(t.labels)`)
        const today = `(now() AT TIME ZONE (SELECT public.store_tz()))::date`
        const due = str(input.due)
        if (due === 'overdue') where.push(`t.due_date < ${today} AND s.category <> 'done'`)
        else if (due === 'today') where.push(`t.due_date = ${today}`)
        else if (due === 'week') where.push(`t.due_date BETWEEN ${today} AND ${today} + 7`)
        else if (due === 'none') where.push('t.due_date IS NULL')
        const sprint = str(input.sprint)
        if (sprint === 'active') where.push(`sp.state = 'active'`)
        else if (sprint) where.push(`t.sprint_id = ${arg(sprint)}::uuid`)
        const lim = Math.min(Math.max(Number(input.limit) || 25, 1), 100)
        const rows = await queryMany(
          `SELECT p.key || '-' || t.number AS key, t.title, t.type, t.priority,
                  COALESCE(s.name, s.key) AS status, s.category,
                  COALESCE(NULLIF(TRIM(u.first_name || ' ' || COALESCE(u.last_name, '')), ''), u.email) AS assignee,
                  to_char(t.due_date, 'YYYY-MM-DD') AS due, sp.name AS sprint, t.labels, t.updated_at
             FROM tasks t
             JOIN task_projects p ON p.id = t.project_id
             LEFT JOIN task_statuses s ON s.id = t.status_id
             LEFT JOIN task_sprints sp ON sp.id = t.sprint_id
             LEFT JOIN admins a ON a.id = t.assigned_to
             LEFT JOIN users u ON u.id = a.user_id
            ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
            ORDER BY t.updated_at DESC
            LIMIT ${lim}`,
          args
        )
        return { tasks: rows, count: rows.length, truncated: rows.length === lim }
      }),
  },
  {
    name: 'get_task',
    description: 'One task in full by key (OPS-42) or id: fields, sub-tasks, links, linked store records, watchers, the last comments and history.',
    inputSchema: { type: 'object', properties: { ref: { type: 'string', description: 'Key or id.' } }, required: ['ref'] },
    mutating: false,
    handler: async ({ ref }, actor) =>
      run(async () => {
        const r = str(ref)
        const issue = await getIssue(r, viewerOf(actor))
        const [comments, activity] = await Promise.all([listComments(issue.key), listActivity(issue.key)])
        return { issue, comments: comments.slice(-10), history: activity.slice(0, 15) }
      }),
  },
  {
    name: 'list_task_projects',
    description: 'Task projects with their keys, workflow statuses (and which may follow which), components and planned or active sprints.',
    inputSchema: { type: 'object', properties: {} },
    mutating: false,
    handler: async () =>
      run(async () => {
        const projects = await listProjects()
        return {
          projects: await Promise.all(
            projects.map(async p => ({
              id: p.id,
              key: p.key,
              name: p.name,
              isDefault: p.isDefault,
              statuses: p.statuses.map(s => ({ id: s.id, name: statusLabel(s), category: s.category, wipLimit: s.wipLimit })),
              transitions: p.transitions,
              components: p.components.map(c => ({ id: c.id, name: c.name })),
              sprints: (await listSprints(p.id, { states: ['planned', 'active'] })).map(s => ({ id: s.id, name: s.name, state: s.state, goal: s.goal, startDate: s.startDate, endDate: s.endDate })),
            }))
          ),
        }
      }),
  },
  {
    name: 'list_task_people',
    description: 'Admins tasks can be assigned to, with their ids.',
    inputSchema: { type: 'object', properties: {} },
    mutating: false,
    handler: async (_input, actor) => run(async () => ({ people: await listPeople(), me: actor?.adminId ?? null })),
  },
  {
    name: 'get_task_board',
    description: "A project's board: each status column with its count, WIP limit and cards. Sprint defaults to the active one.",
    inputSchema: {
      type: 'object',
      properties: { project: { type: 'string', description: 'Project key; default project when empty.' }, sprint: { type: 'string', description: '"active", a sprint id or "none".' }, assignee: { type: 'string' } },
    },
    mutating: false,
    handler: async ({ project, sprint, assignee }, actor) =>
      run(async () => {
        const v = viewerOf(actor)
        const board = await getBoard(v.id, { project: str(project) || null, sprint: str(sprint) || null, assignee: str(assignee) || null })
        return {
          project: board.project.key,
          sprint: board.sprint ? { id: board.sprint.id, name: board.sprint.name, endDate: board.sprint.endDate } : null,
          columns: board.columns.map(c => ({
            status: statusLabel(c.status),
            wipLimit: c.status.wipLimit,
            total: c.total,
            cards: c.issues.slice(0, 20).map(i => ({ key: i.key, title: i.title, priority: i.priority, assignee: i.assignee?.name ?? null, due: i.dueDate })),
          })),
        }
      }),
  },
  {
    name: 'get_tasks_for_record',
    description: 'Tasks linked to a store record: an order, customer, product, invoice, quotation, supplier and so on.',
    inputSchema: {
      type: 'object',
      properties: { kind: { type: 'string', description: RECORD_KIND_LIST.join(' | ') }, id: { type: 'string', description: 'The record id (UUID).' } },
      required: ['kind', 'id'],
    },
    mutating: false,
    handler: async ({ kind, id }) =>
      run(async () => {
        const k = oneOf(kind, RECORD_KIND_LIST, 'kind')!
        const issues = await issuesForRecord(k, str(id))
        return { tasks: issues.map(i => ({ key: i.key, title: i.title, status: i.statusCategory, assignee: i.assignee?.name ?? null, due: i.dueDate })) }
      }),
  },
  ...TASK_PROPOSAL_TOOLS,
]
