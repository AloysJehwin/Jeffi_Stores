import type { NodeSpec } from './types'

export const DATA_NODES: Record<string, NodeSpec> = {
  // Data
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
    label: 'Date and time',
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
