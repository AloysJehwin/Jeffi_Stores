import { forOps, serviceFields, TOOL_FIELDS } from './ops'
import type { NodeSpec, OperationSpec } from './types'

const OPERATIONS: OperationSpec[] = [
  {
    value: 'notify_staff',
    label: 'Notify staff',
    description: "Puts a notification in the team's bell with a title and details, and a link to the run. Use it to tell the team something happened; it does not wait for anyone.",
  },
  {
    value: 'create_task',
    label: 'Create task',
    description:
      "Adds a task for the team, such as calling the customer back or checking something. By default it is saved on the customer's account for the team to work from, and the same open task is not created twice; with Wait until done it is a notification in the team's bell and the run waits until a staff member marks it done.",
    waits: true,
    outputs: [
      { key: 'created', help: 'True when a task was added.', type: 'boolean' },
      { key: 'alreadyOpen', help: 'True when the same task was already open.', type: 'boolean' },
      { key: 'status', help: 'With Wait until done: done or timeout.' },
      { key: 'doneBy', help: 'Who finished it.' },
      { key: 'note', help: 'The note they left.' },
    ],
  },
  {
    value: 'send_for_approval',
    label: 'Send and wait for approval',
    description: 'Asks the team to approve or reject something from the run view and waits for the answer (or for the time to run out). One exit: the item says what they decided, so an If or Switch after it routes the answer.',
    waits: true,
    noTool: true,
    outputs: [
      { key: 'status', help: 'approved, rejected or timeout.' },
      { key: 'decision', help: 'The same as status.' },
      { key: 'approved', help: 'True when it was approved.', type: 'boolean' },
      { key: 'decidedBy', help: 'Who decided.' },
      { key: 'note', help: 'The note they left.' },
      { key: 'approvals', help: 'Everyone who approved, with their notes.', type: 'array' },
    ],
  },
]

export const PEOPLE_NODES: Record<string, NodeSpec> = {
  team: {
    label: 'Team',
    category: 'people',
    description: "The people who run the business: notify them, give them a task, or ask them to approve something and wait for the answer.",
    app: 'Team',
    icon: 'users',
    ports: ['out'],
    waits: true,
    usableAsTool: true,
    toolDescription: 'Tells the team something, or adds a task for them (to call the customer back, check an order). Use it when a person needs to act.',
    operations: OPERATIONS,
    fields: [
      ...serviceFields({ operations: OPERATIONS, defaultOperation: 'notify_staff' }),
      { key: 'title', label: 'Title', kind: 'text', required: true, displayOptions: forOps(['notify_staff']) },
      { key: 'message', label: 'Details', kind: 'textarea', displayOptions: forOps(['notify_staff']) },
      {
        key: 'severity',
        label: 'Importance',
        kind: 'select',
        default: 'info',
        displayOptions: forOps(['notify_staff']),
        options: [
          { value: 'info', label: 'Info' },
          { value: 'warning', label: 'Warning' },
          { value: 'critical', label: 'Critical' },
        ],
      },
      { key: 'title', label: 'What needs doing', kind: 'text', required: true, displayOptions: forOps(['create_task']) },
      { key: 'details', label: 'Details', kind: 'textarea', displayOptions: forOps(['create_task']), help: 'Context the team needs.' },
      {
        key: 'priority',
        label: 'Priority',
        kind: 'select',
        default: 'medium',
        displayOptions: { show: { operation: ['create_task'] }, hide: { waitUntilDone: [true] } },
        options: [
          { value: 'low', label: 'Low' },
          { value: 'medium', label: 'Medium' },
          { value: 'high', label: 'High' },
          { value: 'urgent', label: 'Urgent' },
        ],
      },
      { key: 'waitUntilDone', label: 'Wait until done', kind: 'boolean', default: false, displayOptions: forOps(['create_task']), help: 'Park the run until a staff member marks the task done in the run view. Not on an agent tool call.' },
      { key: 'assignee', label: 'For', kind: 'text', displayOptions: { show: { operation: ['create_task'], waitUntilDone: [true] } }, help: 'A name or team, shown in the notification. Anyone on staff can mark it done.' },
      { key: 'title', label: 'What needs approval', kind: 'text', required: true, displayOptions: forOps(['send_for_approval']) },
      { key: 'details', label: 'Details for the approver', kind: 'textarea', displayOptions: forOps(['send_for_approval']), help: 'Expressions work, such as {{= $json.reason }}.' },
      { key: 'approvals', label: 'Approvals needed', kind: 'number', default: 1, displayOptions: forOps(['send_for_approval']), help: 'Any rejection ends it at once.' },
      { key: 'timeoutMinutes', label: 'Time out after (minutes)', kind: 'minutes', required: true, default: 2880, displayOptions: { show: { operation: ['send_for_approval'] } } },
      { key: 'timeoutMinutes', label: 'Time out after (minutes)', kind: 'minutes', required: true, default: 2880, displayOptions: { show: { operation: ['create_task'], waitUntilDone: [true] } } },
      ...TOOL_FIELDS,
    ],
  },
  'notify.staff': {
    label: 'Notify staff',
    category: 'people',
    deprecated: { replacedBy: 'team' },
    description: 'Puts a notification in the team’s bell, with a link to the run.',
    ports: ['ok', 'error'],
    fields: [
      { key: 'title', label: 'Title', kind: 'text', required: true },
      { key: 'message', label: 'Details', kind: 'textarea' },
      {
        key: 'severity',
        label: 'Importance',
        kind: 'select',
        default: 'info',
        options: [
          { value: 'info', label: 'Info' },
          { value: 'warning', label: 'Warning' },
          { value: 'critical', label: 'Critical' },
        ],
      },
    ],
  },
  'human.approval': {
    label: 'Ask for approval',
    category: 'people',
    deprecated: { replacedBy: 'team' },
    description: 'Parks the run until staff approve or reject it from the run view, or the time runs out.',
    ports: ['approved', 'rejected', 'timeout'],
    outputs: [
      { key: 'status', type: 'string', help: 'pending, approved, rejected or timeout.' },
      { key: 'decidedBy', type: 'string', help: 'Who decided.' },
      { key: 'note', type: 'string', help: 'The note they left.' },
    ],
    fields: [
      { key: 'title', label: 'What needs approval', kind: 'text', required: true },
      { key: 'details', label: 'Details for the approver', kind: 'textarea', help: 'Templates work: {{nodes.order.status}}, {{vars.reason}}.' },
      { key: 'approvals', label: 'Approvals needed', kind: 'number', default: 1, help: 'Any rejection ends it at once.' },
      { key: 'timeoutMinutes', label: 'Time out after (minutes)', kind: 'minutes', required: true, default: 2880 },
    ],
    waits: true,
  },
  'human.task': {
    label: 'Assign a task',
    category: 'people',
    deprecated: { replacedBy: 'team' },
    description: 'Puts a task in the team’s bell and parks the run until a staff member marks it done in the run view, or the time runs out.',
    ports: ['done', 'timeout'],
    outputs: [
      { key: 'status', type: 'string', help: 'pending, done or timeout.' },
      { key: 'doneBy', type: 'string', help: 'Who finished it.' },
      { key: 'note', type: 'string', help: 'The note they left.' },
    ],
    fields: [
      { key: 'title', label: 'What needs doing', kind: 'text', required: true },
      { key: 'details', label: 'Details', kind: 'textarea', help: 'Templates work: {{nodes.last_reply.text}}.' },
      { key: 'assignee', label: 'For', kind: 'text', help: 'A name or team, shown in the notification. Anyone on staff can mark it done.' },
      { key: 'timeoutMinutes', label: 'Time out after (minutes)', kind: 'minutes', required: true, default: 2880 },
    ],
    waits: true,
  },
}
