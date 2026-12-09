import { forOps, serviceFields } from './ops'
import type { NodeSpec, OperationSpec } from './types'

const MANAGER_OPERATIONS: readonly OperationSpec[] = [
  { value: 'get', label: 'Get messages', description: 'Reads what was remembered about this contact: a rolling summary and the latest messages.', outputs: [{ key: 'ok', type: 'boolean', help: 'False when there is no one to remember by.' }, { key: 'found', type: 'boolean', help: 'True when anything was remembered.' }, { key: 'summary', type: 'string', help: 'The rolling summary.' }, { key: 'turns', type: 'array', help: 'The latest messages: { role, text, at }.' }, { key: 'text', type: 'string', help: 'Both as text for a prompt.' }] },
  { value: 'insert', label: 'Insert a message', description: 'Adds a message to what is remembered; past the limit the oldest messages are folded into the summary.', outputs: [{ key: 'ok', type: 'boolean', help: 'False when nothing was saved.' }, { key: 'turns', type: 'number', help: 'How many messages are kept.' }, { key: 'summary', type: 'string', help: 'The rolling summary.' }] },
  { value: 'clear', label: 'Clear memory', description: 'Forgets everything remembered under this memory name.', outputs: [{ key: 'ok', type: 'boolean', help: 'False when there is no one to forget.' }, { key: 'cleared', type: 'boolean', help: 'True once it is gone.' }] },
]

export const MEMORY_NODES: Record<string, NodeSpec> = {
  'memory.read': {
    label: 'Read memory',
    category: 'ai',
    description: 'Reads what was remembered about this contact (a rolling summary and the latest messages). The result is {{nodes.<id>.text}}, {{nodes.<id>.summary}} and {{nodes.<id>.turns}}.',
    ports: ['out', 'error'],
    fields: [
      { key: 'key', label: 'Memory name', kind: 'text', help: 'Optional: keep separate memories per topic, like "support".' },
      { key: 'subjectKey', label: 'Remember by (runs with no contact)', kind: 'text', help: 'For a run with no contact: the value to remember by, like an email address. Ignored when the run has a contact.' },
      { key: 'turns', label: 'Latest messages to read', kind: 'number', default: 10 },
    ],
    deprecated: { replacedBy: 'memory_manager' },
  },
  'memory.write': {
    label: 'Write memory',
    category: 'ai',
    description: 'Adds a message to what is remembered about this contact. Past the limit the oldest messages are folded into the summary.',
    ports: ['out', 'error'],
    fields: [
      { key: 'text', label: 'Message', kind: 'textarea', required: true, default: '{{nodes.last_reply.text}}' },
      {
        key: 'role',
        label: 'Said by',
        kind: 'select',
        default: 'user',
        options: [
          { value: 'user', label: 'The customer' },
          { value: 'assistant', label: 'The assistant' },
        ],
      },
      { key: 'key', label: 'Memory name', kind: 'text', help: 'Optional: keep separate memories per topic, like "support".' },
      { key: 'subjectKey', label: 'Remember by (runs with no contact)', kind: 'text', help: 'For a run with no contact: the value to remember by, like an email address. Ignored when the run has a contact.' },
      { key: 'keepTurns', label: 'Keep the latest messages', kind: 'number', default: 10, help: 'Older ones are folded into the summary.' },
      { key: 'clear', label: 'Forget everything instead', kind: 'boolean', default: false },
    ],
    deprecated: { replacedBy: 'memory_manager' },
  },

  // Memory (WORKFLOW_N8N_NODES.md §3): what an AI Agent remembers about the contact across calls and chats. A sub-node, so it never runs
  // as a step; Chat Memory Manager below is the step that reads, writes and clears the same memory.
  memory: {
    label: 'Memory',
    category: 'ai',
    app: 'AI',
    icon: 'database',
    description:
      'What the AI Agent remembers about this contact across calls and chats: a rolling summary and the latest messages, kept in the database. On a call the summary of each finished call is added to it. Without a Memory the agent only recalls what earlier calls learnt about the contact.',
    ports: [],
    subNode: 'memory',
    fields: [
      {
        key: 'mode',
        label: 'Remember',
        kind: 'select',
        default: 'workflow',
        options: [
          { value: 'workflow', label: 'Across runs (summary and latest messages)' },
          { value: 'none', label: 'Nothing: start fresh every call' },
        ],
      },
      { key: 'key', label: 'Memory name', kind: 'text', displayOptions: { show: { mode: ['workflow'] } }, help: 'Optional: keep separate memories per topic, like "support". The Chat Memory Manager reads the same name.' },
      { key: 'turns', label: 'Latest messages to keep', kind: 'number', default: 6, displayOptions: { show: { mode: ['workflow'] } }, help: 'Older messages are folded into the summary.' },
      { key: 'subjectKey', label: 'Remember by (runs with no contact)', kind: 'text', displayOptions: { show: { mode: ['workflow'] } }, help: 'For a run with no contact: the value to remember by, like an email address. Ignored when the run has a contact.' },
    ],
  },
  memory_manager: {
    label: 'Chat Memory Manager',
    category: 'ai',
    app: 'AI',
    icon: 'database-cog',
    description: 'Reads, writes or clears the memory an AI Agent keeps about this contact (a rolling summary and the latest messages).',
    ports: ['out', 'error'],
    fields: [
      ...serviceFields({ operations: MANAGER_OPERATIONS }),
      { key: 'text', label: 'Message', kind: 'textarea', required: true, default: '{{nodes.last_reply.text}}', displayOptions: forOps(['insert']) },
      {
        key: 'role',
        label: 'Said by',
        kind: 'select',
        default: 'user',
        displayOptions: forOps(['insert']),
        options: [
          { value: 'user', label: 'The customer' },
          { value: 'assistant', label: 'The assistant' },
        ],
      },
      { key: 'key', label: 'Memory name', kind: 'text', help: 'Optional: keep separate memories per topic, like "support".' },
      { key: 'subjectKey', label: 'Remember by (runs with no contact)', kind: 'text', help: 'For a run with no contact: the value to remember by, like an email address. Ignored when the run has a contact.' },
      { key: 'turns', label: 'Latest messages to read', kind: 'number', default: 10, displayOptions: forOps(['get']) },
      { key: 'keepTurns', label: 'Keep the latest messages', kind: 'number', default: 10, displayOptions: forOps(['insert']), help: 'Older ones are folded into the summary.' },
    ],
    operations: MANAGER_OPERATIONS,
  },
}
