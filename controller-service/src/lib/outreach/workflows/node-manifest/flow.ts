import type { NodeSpec } from './types'

const DAYS = [
  { value: 'mon', label: 'Monday' },
  { value: 'tue', label: 'Tuesday' },
  { value: 'wed', label: 'Wednesday' },
  { value: 'thu', label: 'Thursday' },
  { value: 'fri', label: 'Friday' },
  { value: 'sat', label: 'Saturday' },
  { value: 'sun', label: 'Sunday' },
] as const

export const FLOW_NODES: Record<string, NodeSpec> = {
  // Flow
  'flow.noop': {
    label: 'No Operation, do nothing',
    app: 'Core',
    icon: 'arrow-right',
    category: 'flow',
    description: 'Passes the run straight on. Useful as a join point, or to keep a place in the graph.',
    ports: ['out'],
    fields: [],
  },
  'flow.subworkflow': {
    label: 'Execute Workflow',
    app: 'Core',
    icon: 'player-play',
    category: 'flow',
    description: 'Starts another active workflow, for the number this run is about or with no subject, and, if you choose, waits until that run finishes. A workflow that returns a value gives it as {{nodes.<id>.output.result}}.',
    ports: ['completed', 'failed'],
    outputs: [
      { key: 'runId', type: 'string', help: 'The child run.' },
      { key: 'status', type: 'string', help: 'The child run status.' },
      { key: 'result', type: 'object', help: 'What the child returned.' },
    ],
    fields: [
      { key: 'workflowId', label: 'Workflow', kind: 'workflow', required: true, help: 'It must be published and active.' },
      { key: 'inputs', label: 'Inputs', kind: 'workflow_inputs', help: 'What the chosen workflow asks for, if it starts with "Called by another workflow"; the required ones must be filled in.' },
      {
        key: 'subject',
        label: 'Run it for',
        kind: 'select',
        default: 'same',
        options: [
          { value: 'same', label: 'the same number' },
          { value: 'none', label: 'no subject' },
        ],
      },
      { key: 'wait', label: 'Wait until it finishes', kind: 'boolean', default: true },
      { key: 'timeoutMinutes', label: 'Give up after (minutes)', kind: 'minutes', default: 1440 },
    ],
    waits: true,
  },
  'flow.split': {
    label: 'Split A/B',
    app: 'Core',
    icon: 'arrows-shuffle',
    category: 'flow',
    description: 'Sends a share of runs out of "a" and the rest out of "b". The same number always takes the same side.',
    ports: ['a', 'b'],
    outputs: [
      { key: 'side', type: 'string', help: 'The side it took.' },
      { key: 'percent', type: 'number', help: 'The share sent to the first exit.' },
    ],
    fields: [
      { key: 'percent', label: 'Percent to "a"', kind: 'number', required: true, default: 50, help: '0 to 100.' },
      { key: 'salt', label: 'Test name', kind: 'text', help: 'Runs split differently under another name. Leave empty to use this node.' },
    ],
  },
  'flow.wait_until': {
    deprecated: { replacedBy: 'flow.wait' },
    label: 'Wait until',
    category: 'flow',
    description: 'Holds the run until a time of day (India time) or a date.',
    ports: ['out'],
    fields: [
      {
        key: 'mode',
        label: 'Wait for',
        kind: 'select',
        required: true,
        default: 'time_of_day',
        options: [
          { value: 'time_of_day', label: 'the next time of day (IST)' },
          { value: 'date', label: 'a date and time' },
        ],
      },
      { key: 'time', label: 'Time of day (IST)', kind: 'text', default: '10:00', help: '24-hour HH:MM, like 09:30. Used for "time of day".' },
      { key: 'date', label: 'Date and time', kind: 'datetime', help: 'Used for "a date and time"; {{vars.when}} works too.' },
    ],
    waits: true,
  },
  'flow.stop': {
    label: 'Stop and Error',
    app: 'Core',
    icon: 'alert-octagon',
    category: 'flow',
    description: 'Ends the run as failed with a reason you can read in the run view.',
    ports: [],
    fields: [{ key: 'reason', label: 'Reason', kind: 'text', required: true, default: 'Stopped by the workflow' }],
  },
  'flow.loop': {
    label: 'Loop Over Items',
    app: 'Core',
    icon: 'repeat',
    category: 'flow',
    description: 'Runs the steps after "item" once for each entry (or batch of entries) of a list, then goes on from "done". Connect the last step back into this node.',
    ports: ['item', 'done'],
    outputs: [
      { key: 'item', type: 'object', help: 'The current item.' },
      { key: 'index', type: 'number', help: 'Its position, from 0.' },
      { key: 'count', type: 'number', help: 'How many items there are.' },
      { key: 'done', type: 'boolean', help: 'True after the last item.' },
    ],
    fields: [
      { key: 'items', label: 'List', kind: 'text', required: true, help: 'A JSON array like {{trigger.data.items}}, or values separated by commas. Each turn sees {{vars.item}} and {{vars.index}}.' },
      { key: 'max', label: 'At most', kind: 'number', default: 20, help: '1 to 50 entries. A run takes at most 200 steps in all.' },
      { key: 'batchSize', label: 'Batch size', kind: 'number', default: 1, help: 'Entries handled per turn. Above 1, {{vars.item}} is the list of that batch and {{vars.index}} its first position.' },
    ],
  },

  // Second wave: flow, waiting, data
  'flow.dedupe': {
    deprecated: { replacedBy: 'data.remove_duplicates' },
    label: 'Once per contact',
    category: 'flow',
    description: 'Lets a contact through the first time inside a window and sends repeats out of "repeat". It reads this workflow’s earlier runs, so nothing else is stored.',
    ports: ['first', 'repeat'],
    outputs: [
      { key: 'first', type: 'boolean', help: 'True the first time the key is seen.' },
      { key: 'key', type: 'string', help: 'The key.' },
    ],
    fields: [
      { key: 'window', label: 'Window (days)', kind: 'number', required: true, default: 30, help: '0 means ever: a contact is only ever "first" once.' },
      { key: 'key', label: 'Key', kind: 'text', help: 'Empty counts the whole workflow. Use {{trigger.data.order}} to allow once per order.' },
    ],
  },
  'flow.business_hours': {
    deprecated: { replacedBy: 'flow.wait' },
    label: 'Wait for business hours',
    category: 'flow',
    description: 'Passes straight through inside your business hours (India time) and otherwise holds the run until they open.',
    ports: ['out'],
    fields: [
      { key: 'days', label: 'Days', kind: 'multiselect', required: true, options: DAYS, default: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'] },
      { key: 'start', label: 'Opens (IST)', kind: 'text', required: true, default: '10:00', help: '24-hour HH:MM, like 09:30.' },
      { key: 'end', label: 'Closes (IST)', kind: 'text', required: true, default: '19:00', help: '24-hour HH:MM, later than the opening time.' },
    ],
    waits: true,
  },
  'event.emit': {
    label: 'Emit Event',
    app: 'Core',
    icon: 'bolt',
    category: 'flow',
    description: 'Raises a custom event for this contact. Another run of the same contact waiting on that name (Wait for event or Wait for the first of several) continues from it.',
    ports: ['out'],
    fields: [
      { key: 'name', label: 'Event name', kind: 'text', required: true, help: 'Letters, numbers, dots, dashes and underscores, like helpdesk.closed.' },
      { key: 'data', label: 'Data', kind: 'args', help: 'Values the waiting run can read as {{nodes.<id>.<name>}}.' },
    ],
  },
}
