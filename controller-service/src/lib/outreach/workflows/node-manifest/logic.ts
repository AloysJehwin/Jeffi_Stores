import { casePorts } from './shared'
import type { NodeSpec } from './types'

export const LOGIC_NODES: Record<string, NodeSpec> = {
  // Logic
  'logic.if': {
    label: 'If',
    category: 'logic',
    description: 'Compares a value from the run and branches.',
    ports: ['true', 'false'],
    fields: [
      { key: 'value', label: 'Value', kind: 'text', required: true, help: 'For example {{nodes.reply.text}} or {{contact.city}}.' },
      {
        key: 'op',
        label: 'Is',
        kind: 'select',
        required: true,
        default: 'equals',
        options: [
          { value: 'equals', label: 'equal to' },
          { value: 'not_equals', label: 'not equal to' },
          { value: 'contains', label: 'containing' },
          { value: 'empty', label: 'empty' },
          { value: 'not_empty', label: 'not empty' },
          { value: 'gt', label: 'greater than' },
          { value: 'lt', label: 'less than' },
        ],
      },
      { key: 'compare', label: 'Compare with', kind: 'text' },
    ],
  },
  'logic.switch': {
    label: 'Switch',
    category: 'logic',
    description: 'Routes by a value: one exit per case, plus "default".',
    ports: casePorts('cases', 'default'),
    fields: [
      { key: 'value', label: 'Value', kind: 'text', required: true },
      { key: 'cases', label: 'Cases', kind: 'labels', required: true },
    ],
  },
  set: {
    label: 'Set values',
    category: 'logic',
    description: 'Stores values on the run as {{vars.<name>}}.',
    ports: ['out'],
    fields: [{ key: 'values', label: 'Values', kind: 'args', required: true }],
  },
  end: {
    label: 'End',
    category: 'logic',
    description: 'Finishes the run with an outcome.',
    ports: [],
    fields: [{ key: 'outcome', label: 'Outcome', kind: 'text', required: true, default: 'done' }],
  },
}
