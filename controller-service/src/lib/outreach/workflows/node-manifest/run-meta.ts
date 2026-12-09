import type { NodeSpec } from './types'

export const RUN_META_MAX_KEYS = 20
export const RUN_META_KEY = /^[A-Za-z0-9_.-]{1,40}$/
export const RUN_META_MAX_VALUE = 200

export const RUN_META_NODES: Record<string, NodeSpec> = {
  'run.meta': {
    label: 'Execution Data',
    app: 'Core',
    icon: 'database-cog',
    category: 'data',
    description: `Saves up to ${RUN_META_MAX_KEYS} searchable key-value pairs on the run (n8n's custom execution data). They show as columns in the runs list and can be filtered as meta.<key>=<value>. A later node overwrites the same key.`,
    ports: ['out'],
    needsContact: false,
    outputs: [
      { key: 'saved', type: 'number', help: 'How many pairs were saved.' },
      { key: 'dropped', type: 'number', help: 'Pairs left out: a bad key or more than the limit.' },
    ],
    fields: [{ key: 'values', label: 'Values', kind: 'args', required: true, help: 'Key and value; values may use {{templates}} and are cut at 200 characters.' }],
  },
}
