import type { NodeSpec } from './types'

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
  },
}
