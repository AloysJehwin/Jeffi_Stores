import type { NodeSpec } from './types'

/** How a condition compares an item's field with its value (the ConditionsField dropdown and the list executors share this). */
export const CONDITION_OPS = [
  { value: 'equals', label: 'is' },
  { value: 'not_equals', label: 'is not' },
  { value: 'contains', label: 'contains' },
  { value: 'not_contains', label: 'does not contain' },
  { value: 'starts_with', label: 'starts with' },
  { value: 'ends_with', label: 'ends with' },
  { value: 'gt', label: 'is greater than' },
  { value: 'gte', label: 'is at least' },
  { value: 'lt', label: 'is less than' },
  { value: 'lte', label: 'is at most' },
  { value: 'exists', label: 'exists' },
  { value: 'not_exists', label: 'does not exist' },
  { value: 'empty', label: 'is empty' },
  { value: 'not_empty', label: 'is not empty' },
] as const

const ITEMS = { key: 'items', label: 'List', kind: 'text', required: true, help: 'A list, like {{= nodes.lookup.items }}. A JSON array in text works too. Up to 10,000 items.' } as const
const MATCH = {
  key: 'match',
  label: 'Keep when',
  kind: 'select',
  default: 'all',
  options: [
    { value: 'all', label: 'all conditions are true' },
    { value: 'any', label: 'any condition is true' },
  ],
} as const
const OUT = [
  { key: 'items', help: 'The resulting list.' },
  { key: 'count', help: 'How many items it has.' },
] as const

// List nodes (data) and the fan-out node (flow); one spread in the barrel.
export const LIST_NODES: Record<string, NodeSpec> = {
  'list.filter': {
    label: 'Filter list',
    category: 'data',
    description: 'Keeps the items whose fields meet your conditions.',
    ports: ['out', 'error'],
    fields: [ITEMS, { key: 'conditions', label: 'Conditions', kind: 'conditions', required: true, help: 'The field is a path into each item, like total or customer.city.' }, MATCH],
    outputs: [...OUT, { key: 'removed', help: 'How many items were dropped.' }],
  },
  'list.sort': {
    label: 'Sort list',
    category: 'data',
    description: 'Orders a list by one field.',
    ports: ['out', 'error'],
    fields: [
      ITEMS,
      { key: 'field', label: 'Sort by', kind: 'text', help: 'A path into each item. Empty sorts the values themselves.' },
      { key: 'order', label: 'Order', kind: 'select', default: 'asc', options: [{ value: 'asc', label: 'lowest first' }, { value: 'desc', label: 'highest first' }] },
      { key: 'as', label: 'Compare as', kind: 'select', default: 'auto', options: [{ value: 'auto', label: 'numbers when they are numbers' }, { value: 'number', label: 'numbers' }, { value: 'text', label: 'text' }] },
    ],
    outputs: OUT,
  },
  'list.limit': {
    label: 'Limit list',
    category: 'data',
    description: 'Keeps the first or last items of a list.',
    ports: ['out', 'error'],
    fields: [
      ITEMS,
      { key: 'count', label: 'How many', kind: 'number', required: true, default: 10 },
      { key: 'from', label: 'Keep the', kind: 'select', default: 'first', options: [{ value: 'first', label: 'first items' }, { value: 'last', label: 'last items' }] },
      { key: 'skip', label: 'Skip first', kind: 'number', default: 0, help: 'Items to leave out before taking "how many".' },
    ],
    outputs: OUT,
  },
  'list.dedupe': {
    label: 'Remove duplicates',
    category: 'data',
    description: 'Keeps one item for each distinct value of the chosen fields.',
    ports: ['out', 'error'],
    fields: [
      ITEMS,
      { key: 'fields', label: 'Compare fields', kind: 'labels', help: 'Paths into each item. Empty compares whole items.' },
      { key: 'keep', label: 'Keep the', kind: 'select', default: 'first', options: [{ value: 'first', label: 'first of each' }, { value: 'last', label: 'last of each' }] },
    ],
    outputs: [...OUT, { key: 'removed', help: 'How many duplicates were dropped.' }],
  },
  'list.aggregate': {
    label: 'Summarise list',
    category: 'data',
    description: 'Counts items and totals a number field, overall or grouped by a field. Gives count, sum, min, max and average.',
    ports: ['out', 'error'],
    fields: [
      ITEMS,
      { key: 'field', label: 'Number field', kind: 'text', help: 'A path into each item to total, like total. Empty only counts.' },
      { key: 'groupBy', label: 'Group by', kind: 'text', help: 'A path into each item. Empty gives one overall row.' },
    ],
    outputs: [
      { key: 'items', help: 'One row per group: key, count, and sum, min, max, average when a number field is set.' },
      { key: 'count', help: 'How many rows.' },
      { key: 'stats', help: 'The overall row when there is no grouping.' },
    ],
  },
  'list.split_out': {
    label: 'Split out list',
    category: 'data',
    description: 'Turns a field that holds a list (an order’s lines, a reply’s options) into the list itself.',
    ports: ['out', 'error'],
    fields: [
      { key: 'source', label: 'Value', kind: 'text', required: true, help: 'An object, or a list of objects, like {{= nodes.order.record }}.' },
      { key: 'field', label: 'Field with the list', kind: 'text', required: true, help: 'A path, like lines or items.0.options. A list of objects is flattened.' },
    ],
    outputs: OUT,
  },
  'list.merge': {
    label: 'Merge lists',
    category: 'data',
    description: 'Joins two lists: one after the other, matched by a key, or side by side by position.',
    ports: ['out', 'error'],
    fields: [
      { key: 'a', label: 'First list', kind: 'text', required: true, help: 'A list, like {{= nodes.a.items }}.' },
      { key: 'b', label: 'Second list', kind: 'text', required: true },
      {
        key: 'mode',
        label: 'Merge by',
        kind: 'select',
        required: true,
        default: 'append',
        options: [
          { value: 'append', label: 'appending the second after the first' },
          { value: 'inner', label: 'key: only items in both' },
          { value: 'left', label: 'key: every first item, plus matches' },
          { value: 'position', label: 'position: first with first, second with second' },
        ],
      },
      { key: 'keyA', label: 'Key in first list', kind: 'text', help: 'A path. Needed for the key modes.' },
      { key: 'keyB', label: 'Key in second list', kind: 'text', help: 'Empty uses the same path as the first.' },
    ],
    outputs: OUT,
  },
  'list.compare': {
    label: 'Compare lists',
    category: 'data',
    description: 'Finds what was added, removed or changed between an earlier list and a current one, matching items by a key.',
    ports: ['out', 'error'],
    fields: [
      { key: 'before', label: 'Earlier list', kind: 'text', required: true },
      { key: 'after', label: 'Current list', kind: 'text', required: true },
      { key: 'key', label: 'Key', kind: 'text', required: true, help: 'A path that identifies an item, like id or sku.' },
    ],
    outputs: [
      { key: 'added', help: 'Items only in the current list.' },
      { key: 'removed', help: 'Items only in the earlier list.' },
      { key: 'changed', help: 'Items in both that differ: { key, before, after }.' },
      { key: 'changes', help: 'How many were added, removed or changed.' },
    ],
  },
  'list.find': {
    label: 'Find in list',
    category: 'data',
    description: 'Takes "found" with the first item that meets your conditions, or "not_found".',
    ports: ['found', 'not_found', 'error'],
    fields: [ITEMS, { key: 'conditions', label: 'Conditions', kind: 'conditions', required: true }, MATCH],
    outputs: [
      { key: 'item', help: 'The first matching item.' },
      { key: 'index', help: 'Its place in the list, from 0.' },
    ],
  },
  'flow.for_each_run': {
    label: 'Run workflow for each',
    category: 'flow',
    description: 'Starts one run of another workflow for each item of a list, a number of runs a minute, and can wait until they all finish. Each run reads the item as its trigger data.',
    ports: ['out', 'timeout', 'error'],
    fields: [
      { key: 'items', label: 'List', kind: 'text', required: true, help: 'A list, like {{= nodes.orders.items }}. Up to 10,000 items.' },
      { key: 'workflowId', label: 'Workflow to run', kind: 'workflow', required: true, help: 'It must be published and active.' },
      { key: 'phoneField', label: 'Phone field', kind: 'text', help: 'The path in each item that holds the phone number, like customer.phone. Empty starts runs with no contact.' },
      { key: 'perMinute', label: 'Runs a minute', kind: 'number', default: 20, help: '1 to 600. The rest start on the following minutes.' },
      { key: 'wait', label: 'Wait for all to finish', kind: 'boolean', default: false },
      { key: 'timeoutMinutes', label: 'Give up after (minutes)', kind: 'minutes', default: 1440, help: 'Only when waiting.' },
    ],
    waits: true,
    outputs: [
      { key: 'total', help: 'Items in the list.' },
      { key: 'started', help: 'Runs started.' },
      { key: 'completed', help: 'Runs that completed (when waiting).' },
      { key: 'failed', help: 'Runs that failed or were cancelled (when waiting).' },
      { key: 'results', help: 'What each finished run returned, in item order (when waiting; runs without a result are left out).' },
    ],
  },
}
