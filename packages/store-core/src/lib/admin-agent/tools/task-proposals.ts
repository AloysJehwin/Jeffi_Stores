import { queryMany } from '@/lib/shared/db'
import { getIssue } from '@/lib/tasks/issues'
import { listPeople } from '@/lib/tasks/lookup'
import { getProject } from '@/lib/tasks/projects'
import { listSprints } from '@/lib/tasks/sprints'
import { BULK_ACTIONS, ISSUE_TYPES, LINK_KINDS, PRIORITIES, RESOLUTIONS } from '@/lib/tasks/types'
import type { ToolDef } from '../tools'
import { onStoreClock, storeRegion } from '../region'
import { RECORD_KIND_LIST, brief, dateOnly, minutesOf, oneOf, recordNames, resolvePerson, run, statusLabel, statusOf, str, viewerOf, withMentions } from './task-helpers'

// Task changes the agent proposes; each approved action calls the tracker's API (actions/tasks.ts).

export const TASK_PROPOSAL_TOOLS: ToolDef[] = [
  {
    name: 'propose_create_task',
    description:
      'Propose a new task (issue). Give a title; optionally description, type (task, bug, story, epic, subtask), priority, project key, assignee ("me", id or name), dueDate (YYYY-MM-DD), parent key (makes a sub-task), sprint ("active" or id), labels, storyPoints, estimate ("2h 30m") and records to link ([{kind, id}]: order, customer, product, invoice, quotation, supplier...). The admin approves.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Max 255 characters.' },
        description: { type: 'string' },
        type: { type: 'string' },
        priority: { type: 'string' },
        project: { type: 'string' },
        assignee: { type: 'string' },
        dueDate: { type: 'string' },
        parent: { type: 'string' },
        sprint: { type: 'string' },
        labels: { type: 'array', description: 'Label names.' },
        storyPoints: { type: 'number' },
        estimate: { type: 'string' },
        records: { type: 'array', description: 'Store records to link: [{ kind, id }].' },
      },
      required: ['title'],
    },
    mutating: true,
    handler: async (input, actor) =>
      run(async () => {
        const title = str(input.title).slice(0, 255)
        if (!title) throw new Error('title is required')
        const v = viewerOf(actor)
        const parent = str(input.parent) ? await getIssue(str(input.parent), v) : null
        const project = await getProject(parent ? parent.projectId : str(input.project) || null)
        const type = oneOf(input.type, ISSUE_TYPES, 'type') ?? (parent ? 'subtask' : 'task')
        const priority = oneOf(input.priority, PRIORITIES, 'priority') ?? 'medium'
        const assignee = await resolvePerson(input.assignee, actor)
        const dueDate = dateOnly(input.dueDate, 'dueDate') ?? null
        let sprintId: string | null = null
        if (str(input.sprint)) {
          const sprints = await listSprints(project.id, { states: ['planned', 'active'] })
          const s = str(input.sprint) === 'active' ? sprints.find(x => x.state === 'active') : sprints.find(x => x.id === str(input.sprint) || x.name.toLowerCase() === str(input.sprint).toLowerCase())
          if (!s) throw new Error(`No ${str(input.sprint) === 'active' ? 'active sprint' : `sprint "${str(input.sprint)}"`} in ${project.key}`)
          sprintId = s.id
        }
        const estimate = input.estimate != null ? minutesOf(input.estimate) : null
        const labels = Array.isArray(input.labels) ? [...new Set(input.labels.map(str).filter(Boolean))].slice(0, 20) : []
        const recs = Array.isArray(input.records) ? (input.records as { kind: unknown; id: unknown }[]) : []
        const records = recs.map(r => ({ kind: oneOf(r.kind, RECORD_KIND_LIST, 'record kind')!, id: str(r.id) }))
        const linked = await recordNames(actor, records)
        const customerId = records.find(r => r.kind === 'customer')?.id ?? null
        const payload = {
          projectId: project.id,
          type,
          title,
          description: str(input.description) || null,
          priority,
          assigneeId: assignee?.id ?? null,
          dueDate,
          parentId: parent?.id ?? null,
          sprintId,
          labels,
          storyPoints: typeof input.storyPoints === 'number' ? input.storyPoints : null,
          estimateMinutes: estimate,
          customerId,
          records: records.filter(r => r.kind !== 'customer'),
        }
        return {
          proposed: true,
          kind: 'create_task',
          payload,
          confirmation: `Create ${type} "${title}" in ${project.key}${assignee ? ` for ${assignee.name}` : ''}${dueDate ? `, due ${dueDate}` : ''}?`,
          ui_blocks: [
            { type: 'heading', value: 'New task', level: 3 },
            { type: 'text', value: title, weight: 'bold' },
            {
              type: 'kv_pairs',
              pairs: [
                { key: 'Project', value: project.key },
                { key: 'Type', value: type },
                { key: 'Priority', value: priority },
                { key: 'Assignee', value: assignee?.name ?? 'Unassigned' },
                ...(dueDate ? [{ key: 'Due', value: dueDate }] : []),
                ...(parent ? [{ key: 'Parent', value: parent.key }] : []),
                ...(labels.length ? [{ key: 'Labels', value: labels.join(', ') }] : []),
                ...(linked.length ? [{ key: 'Linked', value: linked.join(', ') }] : []),
              ],
            },
          ],
        }
      }),
  },
  {
    name: 'propose_update_task',
    description:
      'Propose changing a task\'s fields: title, description, type, priority, assignee ("me", id, name or "unassigned"), dueDate (YYYY-MM-DD or null), startDate, labels (replaces the list), storyPoints, estimate and remaining ("3h"), sprint ("active", id, or "none" for the backlog), parent key or resolution. To change status use propose_move_task.',
    inputSchema: {
      type: 'object',
      properties: {
        ref: { type: 'string' },
        title: { type: 'string' },
        description: { type: 'string' },
        type: { type: 'string' },
        priority: { type: 'string' },
        assignee: { type: 'string' },
        dueDate: { type: 'string', description: 'YYYY-MM-DD, or null to clear.' },
        startDate: { type: 'string', description: 'YYYY-MM-DD, or null to clear.' },
        labels: { type: 'array', description: 'Replaces the labels.' },
        storyPoints: { type: 'number', description: 'Or null to clear.' },
        estimate: { type: 'string' },
        remaining: { type: 'string' },
        sprint: { type: 'string' },
        parent: { type: 'string' },
        resolution: { type: 'string', description: RESOLUTIONS.join(' | ') },
      },
      required: ['ref'],
    },
    mutating: true,
    handler: async (input, actor) =>
      run(async () => {
        const v = viewerOf(actor)
        const issue = await getIssue(str(input.ref), v)
        const patch: Record<string, unknown> = {}
        const shown: { key: string; value: string }[] = []
        const set = (k: string, val: unknown, label: string, text: string) => {
          patch[k] = val
          shown.push({ key: label, value: text })
        }
        if (input.title !== undefined) set('title', str(input.title).slice(0, 255), 'Title', str(input.title))
        if (input.description !== undefined) set('description', str(input.description) || null, 'Description', str(input.description).slice(0, 120) || '(cleared)')
        const type = oneOf(input.type, ISSUE_TYPES, 'type')
        if (type) set('type', type, 'Type', type)
        const priority = oneOf(input.priority, PRIORITIES, 'priority')
        if (priority) set('priority', priority, 'Priority', priority)
        if (input.assignee !== undefined) {
          const p = await resolvePerson(input.assignee, actor)
          set('assigneeId', p?.id ?? null, 'Assignee', p?.name ?? 'Unassigned')
        }
        if (input.dueDate !== undefined) {
          const d = dateOnly(input.dueDate, 'dueDate') ?? null
          set('dueDate', d, 'Due', d ?? '(none)')
        }
        if (input.startDate !== undefined) {
          const d = dateOnly(input.startDate, 'startDate') ?? null
          set('startDate', d, 'Start', d ?? '(none)')
        }
        if (Array.isArray(input.labels)) {
          const labels = [...new Set(input.labels.map(str).filter(Boolean))].slice(0, 20)
          set('labels', labels, 'Labels', labels.join(', ') || '(none)')
        }
        if (input.storyPoints !== undefined) set('storyPoints', typeof input.storyPoints === 'number' ? input.storyPoints : null, 'Story points', String(input.storyPoints ?? '(none)'))
        if (input.estimate !== undefined) set('estimateMinutes', minutesOf(input.estimate), 'Estimate', str(input.estimate) || '(none)')
        if (input.remaining !== undefined) set('remainingMinutes', minutesOf(input.remaining), 'Remaining', str(input.remaining) || '(none)')
        if (input.sprint !== undefined) {
          const s = str(input.sprint)
          if (!s || s === 'none' || s === 'backlog') set('sprintId', null, 'Sprint', 'Backlog')
          else {
            const sprints = await listSprints(issue.projectId, { states: ['planned', 'active'] })
            const hit = s === 'active' ? sprints.find(x => x.state === 'active') : sprints.find(x => x.id === s || x.name.toLowerCase() === s.toLowerCase())
            if (!hit) throw new Error(`No sprint "${s}" in this project`)
            set('sprintId', hit.id, 'Sprint', hit.name)
          }
        }
        if (input.parent !== undefined) {
          const parent = str(input.parent) ? await getIssue(str(input.parent), v) : null
          set('parentId', parent?.id ?? null, 'Parent', parent?.key ?? '(none)')
        }
        const resolution = oneOf(input.resolution, RESOLUTIONS, 'resolution')
        if (resolution) set('resolution', resolution, 'Resolution', resolution)
        if (!shown.length) throw new Error('Nothing to change')
        return {
          proposed: true,
          kind: 'update_task',
          payload: { ref: issue.key, patch },
          confirmation: `Update ${issue.key}: ${shown.map(s => `${s.key} → ${s.value}`).join('; ')}?`,
          ui_blocks: [
            { type: 'heading', value: `Update ${issue.key}`, level: 3 },
            { type: 'text', value: issue.title, weight: 'bold' },
            { type: 'kv_pairs', pairs: shown },
          ],
        }
      }),
  },
  {
    name: 'propose_move_task',
    description: 'Propose moving a task to another workflow status (by status name, or "todo" / "in_progress" / "done" when the project has one such status). Optional resolution when it lands in done.',
    inputSchema: {
      type: 'object',
      properties: { ref: { type: 'string' }, status: { type: 'string' }, resolution: { type: 'string', description: RESOLUTIONS.join(' | ') } },
      required: ['ref', 'status'],
    },
    mutating: true,
    handler: async ({ ref, status, resolution }, actor) =>
      run(async () => {
        const issue = await getIssue(str(ref), viewerOf(actor))
        const project = await getProject(issue.projectId)
        const to = statusOf(project, status)
        const from = project.statuses.find(s => s.id === issue.statusId) ?? null
        const fromName = from ? statusLabel(from) : issue.statusCategory
        if (to.id === issue.statusId) return { proposed: false, info: `${issue.key} is already ${statusLabel(to)}.` }
        const allowed = issue.statusId ? project.transitions[issue.statusId] : undefined
        if (allowed && allowed.length && !allowed.includes(to.id)) {
          const names = allowed.map(id => project.statuses.find(s => s.id === id)).filter(Boolean).map(s => statusLabel(s!))
          throw new Error(`The workflow doesn't allow ${fromName} → ${statusLabel(to)}. Allowed: ${names.join(', ')}`)
        }
        const res = to.category === 'done' ? oneOf(resolution, RESOLUTIONS, 'resolution') ?? null : null
        return {
          proposed: true,
          kind: 'move_task',
          payload: { ref: issue.key, statusId: to.id, resolution: res },
          confirmation: `Move ${issue.key} from ${fromName} to ${statusLabel(to)}${res ? ` (${res})` : ''}?`,
          ui_blocks: [
            { type: 'heading', value: `Move ${issue.key}`, level: 3 },
            { type: 'text', value: issue.title, weight: 'bold' },
            { type: 'kv_pairs', pairs: [{ key: 'From', value: fromName }, { key: 'To', value: statusLabel(to) }, ...(res ? [{ key: 'Resolution', value: res }] : [])] },
          ],
        }
      }),
  },
  {
    name: 'propose_comment_on_task',
    description: 'Propose a comment on a task. "@Full Name" of an admin mentions and notifies them.',
    inputSchema: { type: 'object', properties: { ref: { type: 'string' }, body: { type: 'string', description: 'Max 10000 characters.' } }, required: ['ref', 'body'] },
    mutating: true,
    handler: async ({ ref, body }, actor) =>
      run(async () => {
        const text = str(body).slice(0, 10000)
        if (!text) throw new Error('body is required')
        const issue = await getIssue(str(ref), viewerOf(actor))
        const m = withMentions(text, await listPeople())
        return {
          proposed: true,
          kind: 'comment_task',
          payload: { ref: issue.key, body: m.body, mentions: m.mentions },
          confirmation: `Comment on ${issue.key}${m.mentions.length ? ` (mentions ${m.mentions.length})` : ''}?`,
          ui_blocks: [{ type: 'heading', value: `Comment on ${issue.key}`, level: 3 }, { type: 'text', value: text }],
        }
      }),
  },
  {
    name: 'propose_link_tasks',
    description: 'Propose a link between two tasks: kind blocks, relates, duplicates or clones ("OPS-1 blocks OPS-2" = ref OPS-1, toRef OPS-2, kind blocks).',
    inputSchema: {
      type: 'object',
      properties: { ref: { type: 'string' }, toRef: { type: 'string' }, kind: { type: 'string', description: LINK_KINDS.join(' | ') } },
      required: ['ref', 'toRef', 'kind'],
    },
    mutating: true,
    handler: async ({ ref, toRef, kind }, actor) =>
      run(async () => {
        const v = viewerOf(actor)
        const [a, b] = await Promise.all([getIssue(str(ref), v), getIssue(str(toRef), v)])
        if (a.id === b.id) throw new Error('A task cannot link to itself')
        const k = oneOf(kind, LINK_KINDS, 'kind')!
        return {
          proposed: true,
          kind: 'link_tasks',
          payload: { ref: a.key, toRef: b.key, kind: k },
          confirmation: `Link ${a.key} ${k} ${b.key}?`,
          ui_blocks: [{ type: 'kv_pairs', pairs: [{ key: a.key, value: a.title }, { key: k, value: '→' }, { key: b.key, value: b.title }] }],
        }
      }),
  },
  {
    name: 'propose_link_task_record',
    description: 'Propose linking a task to a store record (order, customer, product, invoice, quotation, supplier, purchase_order, return...).',
    inputSchema: {
      type: 'object',
      properties: { ref: { type: 'string' }, kind: { type: 'string', description: RECORD_KIND_LIST.join(' | ') }, id: { type: 'string' } },
      required: ['ref', 'kind', 'id'],
    },
    mutating: true,
    handler: async ({ ref, kind, id }, actor) =>
      run(async () => {
        const issue = await getIssue(str(ref), viewerOf(actor))
        const k = oneOf(kind, RECORD_KIND_LIST, 'kind')!
        const rid = str(id)
        if (!rid) throw new Error('id is required')
        const [name] = await recordNames(actor, [{ kind: k, id: rid }])
        return {
          proposed: true,
          kind: 'link_task_record',
          payload: { ref: issue.key, kind: k, id: rid },
          confirmation: `Link ${issue.key} to ${name}?`,
          ui_blocks: [{ type: 'kv_pairs', pairs: [{ key: 'Task', value: `${issue.key} ${issue.title}` }, { key: 'Record', value: name }] }],
        }
      }),
  },
  {
    name: 'propose_log_task_work',
    description: 'Propose logging time on a task: time like "1h 30m" or minutes, optional note, startedAt (ISO) and remaining estimate.',
    inputSchema: {
      type: 'object',
      properties: { ref: { type: 'string' }, time: { type: 'string' }, note: { type: 'string' }, startedAt: { type: 'string' }, remaining: { type: 'string' } },
      required: ['ref', 'time'],
    },
    mutating: true,
    handler: async ({ ref, time, note, startedAt, remaining }, actor) =>
      run(async () => {
        const minutes = minutesOf(time)
        if (!minutes || minutes > 24 * 60) throw new Error('time must be between 1 minute and 24 hours, like "1h 30m"')
        const issue = await getIssue(str(ref), viewerOf(actor))
        const started = str(startedAt)
        if (started && Number.isNaN(Date.parse(started))) throw new Error('startedAt must be an ISO time')
        const rest = remaining !== undefined ? minutesOf(remaining) : undefined
        return {
          proposed: true,
          kind: 'log_task_work',
          payload: { ref: issue.key, minutes, note: str(note) || null, ...(started ? { startedAt: started } : {}), ...(rest !== undefined ? { remainingMinutes: rest } : {}) },
          confirmation: `Log ${str(time)} on ${issue.key}?`,
          ui_blocks: [{ type: 'kv_pairs', pairs: [{ key: 'Task', value: `${issue.key} ${issue.title}` }, { key: 'Time', value: str(time) }, ...(str(note) ? [{ key: 'Note', value: str(note) }] : [])] }],
        }
      }),
  },
  {
    name: 'propose_task_reminder',
    description: 'Propose a "remind me" on a task for the admin chatting: remindAt (ISO time, IST if no zone) and an optional note. Also watch or unwatch it with watch true/false.',
    inputSchema: {
      type: 'object',
      properties: { ref: { type: 'string' }, remindAt: { type: 'string' }, note: { type: 'string' }, watch: { type: 'boolean' } },
      required: ['ref'],
    },
    mutating: true,
    abroad: loc => ({
      description: `Propose a "remind me" on a task for the admin chatting: remindAt (ISO time, the store's ${loc.timeZone} clock if no zone) and an optional note. Also watch or unwatch it with watch true/false.`,
    }),
    handler: async ({ ref, remindAt, note, watch }, actor) =>
      run(async () => {
        const issue = await getIssue(str(ref), viewerOf(actor))
        let at = str(remindAt)
        if (at && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(at)) {
          const region = await storeRegion()
          at = region.isIndia ? `${at.length === 10 ? `${at}T09:00:00` : at}+05:30` : onStoreClock(at, region.timeZone)
        }
        if (at && (Number.isNaN(Date.parse(at)) || Date.parse(at) < Date.now())) throw new Error('remindAt must be a future time')
        if (!at && typeof watch !== 'boolean') throw new Error('Give remindAt, watch, or both')
        return {
          proposed: true,
          kind: 'task_reminder',
          payload: { ref: issue.key, remindAt: at || null, note: str(note) || null, watch: typeof watch === 'boolean' ? watch : null },
          confirmation: `${at ? `Remind you about ${issue.key} at ${at}` : ''}${at && typeof watch === 'boolean' ? ' and ' : ''}${typeof watch === 'boolean' ? `${watch ? 'watch' : 'stop watching'} ${issue.key}` : ''}?`,
          ui_blocks: [{ type: 'kv_pairs', pairs: [{ key: 'Task', value: `${issue.key} ${issue.title}` }, ...(at ? [{ key: 'Remind at', value: at }] : []), ...(typeof watch === 'boolean' ? [{ key: 'Watch', value: watch ? 'Yes' : 'No' }] : [])] }],
        }
      }),
  },
  {
    name: 'propose_sprint_action',
    description:
      'Propose a sprint change in a project: create (name?, goal?, startDate?, endDate?), start (sprintId, startDate, endDate, goal?), complete (sprintId, moveTo: "backlog", "new" or a planned sprint id for unfinished work) or update (sprintId, name/goal/dates).',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', description: 'create | start | complete | update' },
        project: { type: 'string' },
        sprintId: { type: 'string' },
        name: { type: 'string' },
        goal: { type: 'string' },
        startDate: { type: 'string' },
        endDate: { type: 'string' },
        moveTo: { type: 'string' },
      },
      required: ['action'],
    },
    mutating: true,
    handler: async (input) =>
      run(async () => {
        const action = oneOf(input.action, ['create', 'start', 'complete', 'update'] as const, 'action')!
        const project = await getProject(str(input.project) || null)
        const sprints = await listSprints(project.id, { states: ['planned', 'active'] })
        const sprint = action === 'create' ? null : sprints.find(s => s.id === str(input.sprintId) || s.name.toLowerCase() === str(input.sprintId).toLowerCase()) ?? (action === 'complete' ? sprints.find(s => s.state === 'active') : undefined)
        if (action !== 'create' && !sprint) throw new Error(`Name the sprint (sprintId). Open sprints in ${project.key}: ${sprints.map(s => `${s.name} (${s.state}, ${s.id})`).join(', ') || 'none'}`)
        const startDate = dateOnly(input.startDate, 'startDate') ?? undefined
        const endDate = dateOnly(input.endDate, 'endDate') ?? undefined
        if (action === 'start' && (!startDate || !endDate)) throw new Error('start needs startDate and endDate')
        if (action === 'start' && sprints.some(s => s.state === 'active')) throw new Error(`${project.key} already has an active sprint; complete it first`)
        const moveTo = action === 'complete' ? str(input.moveTo) || 'backlog' : undefined
        const body = { name: str(input.name) || undefined, goal: str(input.goal) || undefined, startDate, endDate, ...(moveTo ? { moveTo } : {}) }
        const what = action === 'create' ? `Create a sprint in ${project.key}` : `${action[0].toUpperCase()}${action.slice(1)} ${sprint!.name}`
        return {
          proposed: true,
          kind: 'sprint_action',
          payload: { action, projectId: project.id, sprintId: sprint?.id ?? null, body },
          confirmation: `${what}${moveTo ? `, moving unfinished work to ${moveTo}` : ''}?`,
          ui_blocks: [
            { type: 'heading', value: what, level: 3 },
            { type: 'kv_pairs', pairs: Object.entries(body).filter(([, v]) => v).map(([k, v]) => ({ key: k, value: String(v) })) },
          ],
        }
      }),
  },
  {
    name: 'propose_bulk_update_tasks',
    description: `Propose one change on many tasks (keys, at most 200): action ${BULK_ACTIONS.join(', ')}; value = admin ("me", id or name) for assign, status name for status, priority, sprint ("active", id or "none"), label(s) for labels_add/labels_remove.`,
    inputSchema: {
      type: 'object',
      properties: { refs: { type: 'array', description: 'Task keys.' }, action: { type: 'string' }, value: { type: 'string', description: 'A string, or a list of labels.' } },
      required: ['refs', 'action'],
    },
    mutating: true,
    handler: async ({ refs, action, value }, actor) =>
      run(async () => {
        const keys = Array.isArray(refs) ? [...new Set(refs.map(r => str(r).toUpperCase()).filter(Boolean))] : []
        if (!keys.length || keys.length > 200) throw new Error('refs must list 1 to 200 task keys')
        const act = oneOf(action, BULK_ACTIONS, 'action')!
        const found = await queryMany<{ id: string; key: string; project_id: string }>(
          `SELECT t.id::text, p.key || '-' || t.number AS key, t.project_id::text
             FROM tasks t JOIN task_projects p ON p.id = t.project_id
            WHERE p.key || '-' || t.number = ANY($1::text[]) OR upper(t.id::text) = ANY($1::text[])`,
          [keys]
        )
        const missing = keys.filter(k => !found.some(f => f.key === k || f.id === k.toLowerCase()))
        if (missing.length) throw new Error(`Not found: ${missing.join(', ')}`)
        let val: unknown = value ?? null
        let shown = str(value)
        if (act === 'assign') {
          const p = await resolvePerson(value, actor)
          val = p?.id ?? null
          shown = p?.name ?? 'Unassigned'
        } else if (act === 'priority') val = oneOf(value, PRIORITIES, 'value')
        else if (act === 'status') {
          const projects = [...new Set(found.map(f => f.project_id))]
          if (projects.length > 1) throw new Error('Status changes in bulk need tasks of one project')
          const st = statusOf(await getProject(projects[0]), value)
          val = st.id
          shown = statusLabel(st)
        } else if (act === 'sprint') {
          const s = str(value)
          if (!s || s === 'none' || s === 'backlog') val = null
          else {
            const projects = [...new Set(found.map(f => f.project_id))]
            if (projects.length > 1) throw new Error('Moving to a sprint needs tasks of one project')
            const sprints = await listSprints(projects[0], { states: ['planned', 'active'] })
            const hit = s === 'active' ? sprints.find(x => x.state === 'active') : sprints.find(x => x.id === s || x.name.toLowerCase() === s.toLowerCase())
            if (!hit) throw new Error(`No sprint "${s}"`)
            val = hit.id
            shown = hit.name
          }
        } else if (act === 'labels_add' || act === 'labels_remove') {
          const list = (Array.isArray(value) ? value : [value]).map(str).filter(Boolean)
          if (!list.length) throw new Error('value must name the label(s)')
          val = list
          shown = list.join(', ')
        } else if (act === 'delete') val = null
        return {
          proposed: true,
          kind: 'bulk_update_tasks',
          payload: { ids: found.map(f => f.id), action: act, value: val },
          confirmation: `${act === 'delete' ? 'Delete' : `${act.replace('_', ' ')} → ${shown} on`} ${found.length} task${found.length === 1 ? '' : 's'}?`,
          ui_blocks: [
            { type: 'heading', value: `Bulk ${act.replace('_', ' ')}`, level: 3 },
            { type: 'kv_pairs', pairs: [{ key: 'Tasks', value: found.map(f => f.key).join(', ') }, ...(act !== 'delete' ? [{ key: 'Value', value: shown || '(none)' }] : [])] },
          ],
        }
      }),
  },
  {
    name: 'propose_delete_task',
    description: 'Propose deleting a task for good (its comments, files, links and history go with it). Prefer moving it to done with resolution wont_do.',
    inputSchema: { type: 'object', properties: { ref: { type: 'string' } }, required: ['ref'] },
    mutating: true,
    handler: async ({ ref }, actor) =>
      run(async () => {
        const issue = await getIssue(str(ref), viewerOf(actor))
        return {
          proposed: true,
          kind: 'delete_task',
          payload: { ref: issue.key },
          confirmation: `Delete ${issue.key} "${issue.title}" for good? This cannot be undone.`,
          ui_blocks: [{ type: 'callout', tone: 'warn', message: `Deletes ${issue.key} with its ${issue.children.length} sub-task link(s), comments, files and history.` }, { type: 'kv_pairs', pairs: [brief(issue)].flatMap(b => Object.entries(b).map(([k, v]) => ({ key: k, value: String(v ?? '') }))) }],
        }
      }),
  },
]
