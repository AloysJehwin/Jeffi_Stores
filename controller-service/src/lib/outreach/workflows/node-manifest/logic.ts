import { casePorts } from './shared'
import type { FieldSpec, NodeSpec } from './types'

/** The tests an If condition or a Switch rule can make. The first seven are the original If operators and keep their meaning. */
export const CONDITION_TESTS = [
  { value: 'equals', label: 'is equal to' },
  { value: 'not_equals', label: 'is not equal to' },
  { value: 'contains', label: 'contains' },
  { value: 'not_contains', label: 'does not contain' },
  { value: 'starts_with', label: 'starts with' },
  { value: 'ends_with', label: 'ends with' },
  { value: 'regex', label: 'matches the pattern' },
  { value: 'gt', label: 'is greater than' },
  { value: 'gte', label: 'is at least' },
  { value: 'lt', label: 'is less than' },
  { value: 'lte', label: 'is at most' },
  { value: 'empty', label: 'is empty' },
  { value: 'not_empty', label: 'is not empty' },
  { value: 'is_true', label: 'is true' },
  { value: 'is_false', label: 'is false' },
] as const

const COMBINE = [
  { value: 'and', label: 'AND: all conditions hold' },
  { value: 'or', label: 'OR: any condition holds' },
] as const

/** One condition row: a value, a test, and what to test it against (not used by the empty and true/false tests). */
const CONDITION_ROW: readonly FieldSpec[] = [
  { key: 'left', label: 'Value', kind: 'text', required: true, help: 'For example {{nodes.reply.text}} or {{contact.city}}.' },
  { key: 'op', label: 'Is', kind: 'select', required: true, default: 'equals', options: CONDITION_TESTS },
  { key: 'right', label: 'Compare with', kind: 'text' },
]

const CONDITIONS = (help: string): FieldSpec => ({ key: 'conditions', label: 'Conditions', kind: 'fixed_collection', required: true, fields: CONDITION_ROW, help })

/** The names a Switch in rules mode leaves by: each rule's name (rule_<n> when empty), then "default" unless the fallback is off. */
export const switchRuleNames = (config: Record<string, unknown>): string[] => {
  const rules = Array.isArray(config.rules) ? (config.rules as unknown[]) : []
  const names = rules.map((r, i) => {
    const n = r && typeof r === 'object' ? (r as Record<string, unknown>).name : undefined
    return typeof n === 'string' && n.trim() ? n.trim() : `rule_${i + 1}`
  })
  return [...new Set(names), ...(config.fallback === 'none' ? [] : ['default'])]
}

const switchPorts = (config: Record<string, unknown>): string[] => {
  if (config.mode === 'rules') return switchRuleNames(config)
  const ports = casePorts('cases', 'default')(config)
  return config.fallback === 'none' ? ports.filter(p => p !== 'default') : ports
}

export const LOGIC_NODES: Record<string, NodeSpec> = {
  // Logic
  'logic.if': {
    label: 'If',
    app: 'Core',
    icon: 'arrows-split-2',
    category: 'logic',
    description: 'Branches on conditions: out of "true" when they hold, out of "false" when they do not. Combine several with AND or OR.',
    ports: ['true', 'false'],
    outputs: [
      { key: 'value', type: 'string', help: 'The value of the first condition.' },
      { key: 'result', type: 'boolean', help: 'True when the conditions held.' },
    ],
    fields: [
      CONDITIONS('Each row compares a value with another. Text is compared ignoring case and spaces; numbers by size.'),
      { key: 'combinator', label: 'Combine with', kind: 'select', default: 'and', options: COMBINE },
    ],
  },
  'logic.switch': {
    label: 'Switch',
    app: 'Core',
    icon: 'arrows-split',
    category: 'logic',
    description: 'Routes to one exit. Rules mode: the first rule whose conditions hold. Expression mode: the exit whose case equals the value. Otherwise "default", unless that is turned off.',
    ports: switchPorts,
    outputs: [
      { key: 'value', type: 'string', help: 'Expression mode: the value that was matched.' },
      { key: 'matched', type: 'string', help: 'The exit it took.' },
    ],
    fields: [
      {
        key: 'mode',
        label: 'Mode',
        kind: 'select',
        required: true,
        // A Switch saved as a value and its cases (switchNode in migrate/index.ts, or from before rules) has no mode: it is this one.
        default: 'expression',
        options: [
          { value: 'rules', label: 'Rules' },
          { value: 'expression', label: 'Expression (a value and its cases)' },
        ],
      },
      {
        key: 'rules',
        label: 'Rules',
        kind: 'fixed_collection',
        required: true,
        help: 'Each rule is an exit. The first rule that holds wins.',
        displayOptions: { show: { mode: ['rules'] } },
        fields: [
          { key: 'name', label: 'Exit name', kind: 'text', required: true },
          { key: 'combinator', label: 'Combine with', kind: 'select', default: 'and', options: COMBINE },
          CONDITIONS('Each row compares a value with another.'),
        ],
      },
      {
        key: 'fallback',
        label: 'When nothing matches',
        kind: 'select',
        default: 'default',
        options: [
          { value: 'default', label: 'Leave by "default"' },
          { value: 'none', label: 'Stop here (no exit)' },
        ],
      },
      { key: 'value', label: 'Value', kind: 'text', required: true, displayOptions: { show: { mode: ['expression'] } } },
      { key: 'cases', label: 'Cases', kind: 'labels', required: true, help: 'One exit per case, plus "default". Matched ignoring case.', displayOptions: { show: { mode: ['expression'] } } },
    ],
  },
  set: {
    label: 'Edit Fields (Set)',
    app: 'Core',
    icon: 'edit',
    category: 'logic',
    description: 'Stores values on the run as {{vars.<name>}} and as this step’s output. Type each value, or give them as JSON.',
    ports: ['out'],
    fields: [
      {
        key: 'mode',
        label: 'Mode',
        kind: 'select',
        default: 'manual',
        options: [
          { value: 'manual', label: 'Manual mapping' },
          { value: 'json', label: 'JSON' },
        ],
      },
      { key: 'values', label: 'Fields to set', kind: 'args', required: true, displayOptions: { show: { mode: ['manual'] } } },
      { key: 'json', label: 'JSON', kind: 'json', required: true, help: 'An object, like {"city": "{{contact.city}}"}.', displayOptions: { show: { mode: ['json'] } } },
    ],
  },
  end: {
    label: 'End',
    app: 'Core',
    icon: 'player-stop',
    category: 'logic',
    description: 'Finishes the run with an outcome. A callable workflow can hand a result back to the workflow that called it, as {{nodes.<id>.output.result}}.',
    ports: [],
    fields: [
      { key: 'outcome', label: 'Outcome', kind: 'text', required: true, default: 'done' },
      { key: 'result', label: 'Result', kind: 'mapping', help: 'Name and {{template}} pairs the caller reads; leave empty to hand back nothing.' },
    ],
  },
}
