import { needContact, type NodeSpec } from './types'

export const PEOPLE_NODES: Record<string, NodeSpec> = needContact({
  'notify.staff': {
    label: 'Notify staff',
    category: 'people',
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
})
