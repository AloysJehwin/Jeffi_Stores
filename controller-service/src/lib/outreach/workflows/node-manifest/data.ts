import { forOps, serviceFields } from './ops'
import type { FieldSpec, NodeSpec } from './types'

// The n8n-named data nodes work on a list held in a field (an earlier step's items, a trigger's rows). Each runs the same code
// the list.* nodes ran (nodes/lists.ts), so an old list node becomes one of these with its config unchanged.
const ITEMS: FieldSpec = { key: 'items', label: 'List', kind: 'text', required: true, help: 'A list, like {{= nodes.lookup.items }}. A JSON array in text works too. Up to 10,000 items.' }
const MATCH: FieldSpec = {
  key: 'match',
  label: 'Keep when',
  kind: 'select',
  default: 'all',
  options: [
    { value: 'all', label: 'all conditions are true' },
    { value: 'any', label: 'any condition is true' },
  ],
}
const OUT = [
  { key: 'items', help: 'The resulting list.' },
  { key: 'count', help: 'How many items it has.' },
] as const
const LIST_PORTS = ['out', 'error'] as const
const DEDUPE_OPERATIONS = [
  { value: 'items', label: 'Remove repeated items from a list', ports: LIST_PORTS },
  { value: 'runs', label: 'Remove contacts already seen in earlier runs', ports: ['first', 'repeat'] as const },
] as const

export const DATA_NODES: Record<string, NodeSpec> = {
  // Data
  'data.filter': {
    label: 'Filter',
    app: 'Core',
    icon: 'filter',
    category: 'data',
    description: 'Keeps the items of a list whose fields meet your conditions.',
    ports: LIST_PORTS,
    fields: [ITEMS, { key: 'conditions', label: 'Conditions', kind: 'conditions', required: true, help: 'The field is a path into each item, like total or customer.city.' }, MATCH],
    outputs: [...OUT, { key: 'removed', help: 'How many items were dropped.' }],
  },
  'data.sort': {
    label: 'Sort',
    app: 'Core',
    icon: 'arrows-sort',
    category: 'data',
    description: 'Orders a list by one field.',
    ports: LIST_PORTS,
    fields: [
      ITEMS,
      { key: 'field', label: 'Sort by', kind: 'text', help: 'A path into each item. Empty sorts the values themselves.' },
      { key: 'order', label: 'Order', kind: 'select', default: 'asc', options: [{ value: 'asc', label: 'lowest first' }, { value: 'desc', label: 'highest first' }] },
      { key: 'as', label: 'Compare as', kind: 'select', default: 'auto', options: [{ value: 'auto', label: 'numbers when they are numbers' }, { value: 'number', label: 'numbers' }, { value: 'text', label: 'text' }] },
    ],
    outputs: OUT,
  },
  'data.limit': {
    label: 'Limit',
    app: 'Core',
    icon: 'list-numbers',
    category: 'data',
    description: 'Keeps the first or last items of a list.',
    ports: LIST_PORTS,
    fields: [
      ITEMS,
      { key: 'count', label: 'Max items', kind: 'number', required: true, default: 10 },
      { key: 'from', label: 'Keep the', kind: 'select', default: 'first', options: [{ value: 'first', label: 'first items' }, { value: 'last', label: 'last items' }] },
      { key: 'skip', label: 'Skip first', kind: 'number', default: 0, help: 'Items to leave out before taking the max.' },
    ],
    outputs: OUT,
  },
  'data.remove_duplicates': {
    label: 'Remove Duplicates',
    app: 'Core',
    icon: 'copy-off',
    category: 'data',
    description: 'Keeps one item for each distinct value of the chosen fields. Across runs, it lets a contact (or a key such as an order) through the first time inside a window and sends repeats out of "repeat".',
    ports: LIST_PORTS,
    operations: DEDUPE_OPERATIONS,
    fields: [
      ...serviceFields({ operations: DEDUPE_OPERATIONS }),
      { ...ITEMS, displayOptions: forOps(['items']) },
      { key: 'fields', label: 'Compare fields', kind: 'labels', help: 'Paths into each item. Empty compares whole items.', displayOptions: forOps(['items']) },
      { key: 'keep', label: 'Keep the', kind: 'select', default: 'first', options: [{ value: 'first', label: 'first of each' }, { value: 'last', label: 'last of each' }], displayOptions: forOps(['items']) },
      { key: 'window', label: 'Window (days)', kind: 'number', default: 30, help: '0 means ever: a contact is only ever "first" once. It reads this workflow’s earlier runs, so nothing else is stored.', displayOptions: forOps(['runs']) },
      { key: 'key', label: 'Key', kind: 'text', help: 'Empty counts the whole workflow. Use {{trigger.data.order}} to allow once per order.', displayOptions: forOps(['runs']) },
    ],
    outputs: [
      { key: 'items', help: 'Repeated items removed: the resulting list.' },
      { key: 'count', help: 'Repeated items removed: how many items it has.' },
      { key: 'removed', help: 'Repeated items removed: how many duplicates were dropped.' },
      { key: 'first', type: 'boolean', help: 'Across runs: true the first time the key is seen.' },
      { key: 'key', type: 'string', help: 'Across runs: the key.' },
    ],
  },
  'data.split_out': {
    label: 'Split Out',
    app: 'Core',
    icon: 'arrows-split-2',
    category: 'data',
    description: 'Turns a field that holds a list (an order’s lines, a reply’s options) into the list itself.',
    ports: LIST_PORTS,
    fields: [
      { key: 'source', label: 'Value', kind: 'text', required: true, help: 'An object, or a list of objects, like {{= nodes.order.record }}.' },
      { key: 'field', label: 'Field to split out', kind: 'text', required: true, help: 'A path, like lines or items.0.options. A list of objects is flattened.' },
    ],
    outputs: OUT,
  },
  'data.aggregate': {
    label: 'Aggregate',
    app: 'Core',
    icon: 'sum',
    category: 'data',
    description: 'Counts items and totals a number field, overall or grouped by a field. Gives count, sum, min, max and average.',
    ports: LIST_PORTS,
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
  'data.merge_lists': {
    label: 'Merge Lists',
    app: 'Core',
    icon: 'arrows-join-2',
    category: 'data',
    description: 'Joins two lists: one after the other, matched by a key, or side by side by position.',
    ports: LIST_PORTS,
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
      { key: 'keyA', label: 'Key in first list', kind: 'text', help: 'A path. Needed for the key modes.', displayOptions: { show: { mode: ['inner', 'left'] } } },
      { key: 'keyB', label: 'Key in second list', kind: 'text', help: 'Empty uses the same path as the first.', displayOptions: { show: { mode: ['inner', 'left'] } } },
    ],
    outputs: OUT,
  },
  'data.compare': {
    label: 'Compare Datasets',
    app: 'Core',
    icon: 'git-compare',
    category: 'data',
    description: 'Finds what was added, removed or changed between an earlier list and a current one, matching items by a key.',
    ports: LIST_PORTS,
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
  'data.lookup': {
    label: 'Look up record',
    category: 'data',
    description: 'Reads the contact, a store customer, an order or a product. Orders must belong to the contact.',
    ports: ['found', 'not_found'],
    outputs: [
      { key: 'found', type: 'boolean', help: 'Whether a record was found.' },
      { key: 'kind', type: 'string', help: 'What was looked up.' },
      { key: 'record', type: 'object', help: 'The record (its fields depend on the kind).' },
    ],
    fields: [
      {
        key: 'kind',
        label: 'Look up',
        kind: 'select',
        required: true,
        default: 'contact',
        options: [
          { value: 'contact', label: 'Contact' },
          { value: 'customer', label: 'Store customer' },
          { value: 'order', label: 'Order' },
          { value: 'product', label: 'Product' },
        ],
      },
      { key: 'ref', label: 'Id, number or phone', kind: 'text', help: 'Empty looks up the contact (or the customer on the contact’s phone). An order takes its number; a product its id or slug.' },
    ],
  },
  'data.transform': {
    deprecated: { replacedBy: 'set' },
    label: 'Transform data',
    category: 'data',
    description: 'Sets several run values from templates, or from a JSON answer with paths like $.items.0.name.',
    ports: ['out'],
    outputs: [
      { key: '<name>', type: 'any', help: 'One key per value you set; also {{vars.<name>}}.' },
    ],
    fields: [
      { key: 'source', label: 'JSON source', kind: 'text', help: 'For example {{nodes.call_api.body}}. Needed only for $.paths.' },
      { key: 'values', label: 'Values', kind: 'mapping', required: true, help: 'Name on the left; on the right a {{template}} or a $.path into the source. They become {{vars.<name>}}.' },
    ],
  },
  'data.date': {
    label: 'Date & Time',
    app: 'Core',
    icon: 'calendar-time',
    category: 'data',
    description: 'Adds or subtracts a time from a date, or formats it.',
    ports: ['out', 'error'],
    outputs: [
      { key: 'iso', type: 'string', help: 'The result as an ISO time.' },
      { key: 'formatted', type: 'string', help: 'The result in the chosen format.' },
      { key: 'epoch', type: 'number', help: 'The result in seconds since 1970.' },
    ],
    fields: [
      { key: 'base', label: 'Date', kind: 'datetime', help: 'Empty means now.' },
      {
        key: 'op',
        label: 'Do',
        kind: 'select',
        required: true,
        default: 'add',
        options: [
          { value: 'add', label: 'Add' },
          { value: 'subtract', label: 'Subtract' },
          { value: 'format', label: 'Only format' },
        ],
      },
      { key: 'amount', label: 'Amount', kind: 'number', default: 1 },
      {
        key: 'unit',
        label: 'Unit',
        kind: 'select',
        default: 'days',
        options: [
          { value: 'minutes', label: 'minutes' },
          { value: 'hours', label: 'hours' },
          { value: 'days', label: 'days' },
        ],
      },
      {
        key: 'format',
        label: 'Format',
        kind: 'select',
        default: 'iso',
        options: [
          { value: 'iso', label: 'ISO (2026-12-02T10:00:00Z)' },
          { value: 'date_ist', label: 'Date, IST (2 Dec 2026)' },
          { value: 'datetime_ist', label: 'Date and time, IST' },
          { value: 'time_ist', label: 'Time, IST' },
          { value: 'epoch', label: 'Unix seconds' },
        ],
      },
      { key: 'name', label: 'Save as', kind: 'text', help: 'A name to keep the result under as {{vars.<name>}}.' },
    ],
  },
  'list.add': {
    label: 'Move to list',
    category: 'data',
    description: 'Puts the contact on another outreach list (a contact is on one list, so this moves it). The list must be in the same program.',
    ports: ['ok', 'error'],
    fields: [{ key: 'listId', label: 'List', kind: 'list', required: true }],
  },
  'data.math': {
    label: 'Math',
    category: 'data',
    description: 'Works out a sum with + - * / % and brackets. Numbers and {{vars}} only; anything else is an error.',
    ports: ['ok', 'error'],
    outputs: [
      { key: 'ok', type: 'boolean', help: 'False when the sum could not be worked out.' },
      { key: 'result', type: 'number', help: 'The result.' },
    ],
    fields: [
      { key: 'expression', label: 'Expression', kind: 'text', required: true, help: 'For example ({{vars.total}} - {{vars.discount}}) * 1.18.' },
      { key: 'name', label: 'Save as', kind: 'text', required: true, help: 'The result becomes {{vars.<name>}}.' },
      { key: 'decimals', label: 'Round to (decimals)', kind: 'number', help: 'Empty keeps every decimal.' },
    ],
  },
  'data.random': {
    label: 'Random',
    category: 'data',
    description: 'Picks one of your values, or a whole number in a range, at random.',
    ports: ['out'],
    outputs: [
      { key: 'value', type: 'any', help: 'The picked value.' },
    ],
    fields: [
      {
        key: 'mode',
        label: 'Pick',
        kind: 'select',
        required: true,
        default: 'pick',
        options: [
          { value: 'pick', label: 'one of my values' },
          { value: 'integer', label: 'a whole number in a range' },
        ],
      },
      { key: 'values', label: 'Values', kind: 'labels', help: 'For "one of my values".' },
      { key: 'min', label: 'From', kind: 'number', default: 1, help: 'For a range, included.' },
      { key: 'max', label: 'To', kind: 'number', default: 100, help: 'For a range, included.' },
      { key: 'name', label: 'Save as', kind: 'text', required: true, help: 'The result becomes {{vars.<name>}}.' },
    ],
  },
  'data.json': {
    label: 'JSON',
    category: 'data',
    description: 'Turns a JSON text into run values, or turns a run value into JSON text.',
    ports: ['ok', 'error'],
    outputs: [
      { key: 'ok', type: 'boolean', help: 'False when the text was not JSON.' },
      { key: 'json', type: 'object', help: 'The parsed or built JSON.' },
      { key: 'value', type: 'any', help: 'The parsed value.' },
    ],
    fields: [
      {
        key: 'mode',
        label: 'Do',
        kind: 'select',
        required: true,
        default: 'parse',
        options: [
          { value: 'parse', label: 'Parse a JSON text' },
          { value: 'stringify', label: 'Stringify a run value' },
        ],
      },
      { key: 'source', label: 'JSON text', kind: 'text', help: 'For "parse", like {{nodes.call_api.body}}. A JSON object becomes one value per key unless you give a name.' },
      { key: 'variable', label: 'Run value', kind: 'text', help: 'For "stringify": the name of a value, like order or order.items.' },
      { key: 'name', label: 'Save as', kind: 'text', help: 'Keeps the whole result under {{vars.<name>}}. For "stringify" the default is <value>_json.' },
    ],
  },
}

DATA_NODES['data.validate'] = {
  label: 'Check fields',
  category: 'data',
  description: 'Checks a phone, an email and required values. Valid takes the first exit, anything wrong the second.',
  ports: ['valid', 'invalid'],
  outputs: [
    { key: 'valid', type: 'boolean', help: 'True when every check passed.' },
    { key: 'errors', type: 'array', help: 'Each failed check: { field, error }.' },
    { key: 'phone', type: 'string', help: 'The phone as +91XXXXXXXXXX, empty when not set or not valid.' },
    { key: 'email', type: 'string', help: 'The email in lower case, empty when not set or not valid.' },
  ],
  fields: [
    { key: 'phone', label: 'Phone', kind: 'text', help: 'For example {{input.phone}}. Checked and turned into +91XXXXXXXXXX when set.' },
    { key: 'email', label: 'Email', kind: 'text', help: 'For example {{input.email}}. Checked and lower-cased when set.' },
    { key: 'required', label: 'Required values', kind: 'args', help: 'A name on the left, a {{template}} on the right; each must come out non-empty.' },
  ],
}
