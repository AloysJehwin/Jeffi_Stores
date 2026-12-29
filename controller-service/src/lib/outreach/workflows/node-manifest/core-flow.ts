// n8n flow nodes for the items engine (infra/docs/plans/WORKFLOWS_N8N_FULL_PARITY.md). Executors: items/nodes/flow.ts.

import { FORM_FIELDS } from './core-triggers'
import type { FieldSpec, NodeSpec } from './types'

const EMPTY_FILTER = { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict' }, conditions: [], combinator: 'and' }

const flow = (label: string, icon: string, description: string, rest: Omit<NodeSpec, 'label' | 'icon' | 'description' | 'category' | 'app' | 'group' | 'items'>): NodeSpec => ({ label, icon, description, category: 'flow', app: 'Core', group: 'Flow', items: true, ...rest })

const CONDITIONS: FieldSpec = { key: 'conditions', label: 'Conditions', kind: 'filter', required: true, default: EMPTY_FILTER, help: 'Compare values; add several and choose whether all or any must hold.' }
const LOOSE: FieldSpec = { key: 'looseTypeValidation', label: 'Convert types where required', kind: 'boolean', default: false, help: 'Turn text into numbers, dates or true/false where the comparison needs it, instead of failing.' }
const IGNORE_CASE: FieldSpec = { key: 'ignoreCase', label: 'Ignore case', kind: 'boolean', default: false, help: 'Treat capital and small letters as the same.' }

const optionsOf = (config: Record<string, unknown>) => (config.options && typeof config.options === 'object' ? config.options : {}) as Record<string, unknown>
const rulesOf = (config: Record<string, unknown>) => ((config.rules as { values?: unknown[] } | undefined)?.values ?? []) as Record<string, unknown>[]

/** The exits of a Switch, by position: '0', '1', ... and 'fallback'. Ids stay fixed when outputs are renamed. */
export const switchPorts = (config: Record<string, unknown>): string[] => {
  if (config.mode === 'expression') {
    const n = Math.max(1, Math.min(500, Number(config.numberOutputs ?? 4) || 4))
    return Array.from({ length: n }, (_, i) => String(i))
  }
  const ports = rulesOf(config).map((_, i) => String(i))
  if (optionsOf(config).fallbackOutput === 'extra') ports.push('fallback')
  return ports.length ? ports : ['0']
}

/** The names a Switch shows on renamed outputs. */
export const switchPortLabels = (config: Record<string, unknown>): Record<string, string> => {
  const out: Record<string, string> = {}
  if (config.mode === 'expression') return out
  rulesOf(config).forEach((r, i) => { if (r?.renameOutput === true && typeof r.outputKey === 'string' && r.outputKey.trim()) out[String(i)] = r.outputKey.trim() })
  const fb = optionsOf(config).renameFallbackOutput
  if (optionsOf(config).fallbackOutput === 'extra' && typeof fb === 'string' && fb.trim()) out.fallback = fb.trim()
  return out
}

/** The inputs of a Merge: `numberInputs` for append and choose branch, two otherwise. */
export const mergeInputs = (config: Record<string, unknown>): string[] => {
  const n = config.mode === 'append' || config.mode === 'chooseBranch' ? Math.max(2, Math.min(10, Number(config.numberInputs ?? 2) || 2)) : 2
  return Array.from({ length: n }, (_, i) => `input${i + 1}`)
}

const TIME_UNITS = [
  { value: 'seconds', label: 'Seconds' },
  { value: 'minutes', label: 'Minutes' },
  { value: 'hours', label: 'Hours' },
  { value: 'days', label: 'Days' },
]

const RESPONSE_HEADERS: FieldSpec = {
  key: 'responseHeaders',
  label: 'Response headers',
  kind: 'fixed_collection',
  wrap: 'entries',
  help: 'Headers sent back to the caller.',
  fields: [
    { key: 'name', label: 'Name', kind: 'text' },
    { key: 'value', label: 'Value', kind: 'text' },
  ],
}

export const CORE_FLOW_NODES: Record<string, NodeSpec> = {
  'core.if': flow('If', 'git-branch', 'Sends each item out of "true" or "false" depending on conditions.', {
    n8nType: 'n8n-nodes-base.if',
    ports: ['true', 'false'],
    fields: [
      CONDITIONS,
      LOOSE,
      { key: 'options', label: 'Options', kind: 'collection', default: {}, help: 'Extra settings.', fields: [IGNORE_CASE] },
    ],
  }),
  'core.filter': flow('Filter', 'filter', 'Keeps only the items that meet the conditions.', {
    n8nType: 'n8n-nodes-base.filter',
    ports: ['out'],
    fields: [
      CONDITIONS,
      LOOSE,
      { key: 'options', label: 'Options', kind: 'collection', default: {}, help: 'Extra settings.', fields: [IGNORE_CASE] },
    ],
  }),
  'core.switch': flow('Switch', 'arrows-split', 'Routes each item to the output of the first rule it matches, or by a number you compute.', {
    n8nType: 'n8n-nodes-base.switch',
    ports: switchPorts,
    portLabels: switchPortLabels,
    fields: [
      {
        key: 'mode',
        label: 'Mode',
        kind: 'select',
        default: 'rules',
        options: [
          { value: 'rules', label: 'Rules' },
          { value: 'expression', label: 'Expression' },
        ],
        help: 'Rules: build a condition per output. Expression: write the number of the output.',
      },
      {
        key: 'rules',
        label: 'Routing rules',
        kind: 'fixed_collection',
        wrap: 'values',
        default: { values: [{ conditions: EMPTY_FILTER, renameOutput: false }] },
        displayOptions: { show: { mode: ['rules'] } },
        help: 'Each rule is an output.',
        fields: [
          { key: 'conditions', label: 'Conditions', kind: 'filter', default: EMPTY_FILTER, help: 'When these hold, the item goes to this output.' },
          { key: 'renameOutput', label: 'Rename output', kind: 'boolean', default: false, help: 'Give this output a name of your own.' },
          { key: 'outputKey', label: 'Output name', kind: 'text', default: '', displayOptions: { show: { renameOutput: [true] } }, help: 'The name shown on this output.' },
        ],
      },
      { key: 'numberOutputs', label: 'Number of outputs', kind: 'number', default: 4, min: 1, max: 500, displayOptions: { show: { mode: ['expression'] } }, help: 'How many outputs the node has.' },
      { key: 'output', label: 'Output index', kind: 'number', default: 0, displayOptions: { show: { mode: ['expression'] } }, help: 'The output each item goes to, counted from 0. Write an expression to pick it per item.' },
      {
        key: 'options',
        label: 'Options',
        kind: 'collection',
        default: {},
        displayOptions: { show: { mode: ['rules'] } },
        help: 'Extra settings.',
        fields: [
          { key: 'fallbackOutput', label: 'Fallback output', kind: 'select', default: 'none', options: [{ value: 'none', label: 'None' }, { value: 'extra', label: 'Extra output' }], help: 'Where items that match no rule go: nowhere, an extra output, or the output of a rule (its number, from 0).' },
          { key: 'renameFallbackOutput', label: 'Fallback output name', kind: 'text', default: '', displayOptions: { show: { fallbackOutput: ['extra'] } }, help: 'The name shown on the extra output.' },
          IGNORE_CASE,
          LOOSE,
          { key: 'allMatchingOutputs', label: 'Send data to all matching outputs', kind: 'boolean', default: false, help: 'Off: the first matching rule wins. On: every matching rule gets the item.' },
        ],
      },
    ],
  }),
  'core.merge': flow('Merge', 'arrows-join', 'Joins the items of two or more inputs: append them, combine them by field, by position or all pairs, or pick one input.', {
    n8nType: 'n8n-nodes-base.merge',
    ports: ['out'],
    inputs: mergeInputs,
    fields: [
      {
        key: 'mode',
        label: 'Mode',
        kind: 'select',
        default: 'append',
        options: [
          { value: 'append', label: 'Append' },
          { value: 'combine', label: 'Combine' },
          { value: 'combineBySql', label: 'SQL Query' },
          { value: 'chooseBranch', label: 'Choose Branch' },
        ],
        help: 'How the inputs are joined.',
      },
      {
        key: 'combineBy',
        label: 'Combine by',
        kind: 'select',
        default: 'combineByFields',
        displayOptions: { show: { mode: ['combine'] } },
        options: [
          { value: 'combineByFields', label: 'Matching Fields' },
          { value: 'combineByPosition', label: 'Position' },
          { value: 'combineAll', label: 'All Possible Combinations' },
        ],
        help: 'Matching Fields: join rows with equal field values. Position: pair item 1 with item 1. All: every item of input 1 with every item of input 2.',
      },
      { key: 'fieldsToMatchString', label: 'Fields to match', kind: 'text', default: '', displayOptions: { show: { mode: ['combine'], combineBy: ['combineByFields'] } }, help: 'Field names (comma separated) that have the same name in both inputs.' },
      {
        key: 'advanced',
        label: 'Different field names',
        kind: 'boolean',
        default: false,
        displayOptions: { show: { mode: ['combine'], combineBy: ['combineByFields'] } },
        help: 'Match fields that are named differently in each input.',
      },
      {
        key: 'mergeByFields',
        label: 'Fields to match',
        kind: 'fixed_collection',
        wrap: 'values',
        displayOptions: { show: { mode: ['combine'], combineBy: ['combineByFields'], advanced: [true] } },
        help: 'One row per pair of fields.',
        fields: [
          { key: 'field1', label: 'Input 1 field', kind: 'text', default: '', help: 'The field in input 1.' },
          { key: 'field2', label: 'Input 2 field', kind: 'text', default: '', help: 'The field in input 2.' },
        ],
      },
      {
        key: 'joinMode',
        label: 'Output type',
        kind: 'select',
        default: 'keepMatches',
        displayOptions: { show: { mode: ['combine'], combineBy: ['combineByFields'] } },
        options: [
          { value: 'keepMatches', label: 'Keep matches' },
          { value: 'keepNonMatches', label: 'Keep non-matches' },
          { value: 'keepEverything', label: 'Keep everything' },
          { value: 'enrichInput1', label: 'Enrich input 1' },
          { value: 'enrichInput2', label: 'Enrich input 2' },
        ],
        help: 'Which items come out.',
      },
      {
        key: 'outputDataFrom',
        label: 'Output data from',
        kind: 'select',
        default: 'both',
        displayOptions: { show: { mode: ['combine'], combineBy: ['combineByFields'], joinMode: ['keepMatches', 'keepNonMatches'] } },
        options: [
          { value: 'both', label: 'Both inputs merged together' },
          { value: 'input1', label: 'Input 1' },
          { value: 'input2', label: 'Input 2' },
        ],
        help: 'Which input the output items are taken from.',
      },
      {
        key: 'chooseBranchMode',
        label: 'Choose branch mode',
        kind: 'select',
        default: 'waitForAll',
        displayOptions: { show: { mode: ['chooseBranch'] } },
        options: [{ value: 'waitForAll', label: 'Wait for both inputs to arrive' }],
        help: 'The node waits until every input has data.',
      },
      {
        key: 'output',
        label: 'Output type',
        kind: 'select',
        default: 'specifiedInput',
        displayOptions: { show: { mode: ['chooseBranch'] } },
        options: [
          { value: 'specifiedInput', label: 'Specified input' },
          { value: 'empty', label: 'A single empty item' },
        ],
        help: 'What comes out.',
      },
      { key: 'useDataOfInput', label: 'Use data of input', kind: 'number', default: 1, min: 1, max: 10, displayOptions: { show: { mode: ['chooseBranch'], output: ['specifiedInput'] } }, help: 'The input whose items come out, counted from 1.' },
      { key: 'numberInputs', label: 'Number of inputs', kind: 'number', default: 2, min: 2, max: 10, displayOptions: { show: { mode: ['append', 'chooseBranch'] } }, help: 'How many inputs the node has.' },
      {
        key: 'options',
        label: 'Options',
        kind: 'collection',
        default: {},
        displayOptions: { show: { mode: ['combine'] } },
        help: 'Extra settings.',
        fields: [
          {
            key: 'clashHandling',
            label: 'Clash handling',
            kind: 'fixed_collection',
            wrap: 'values',
            multiple: false,
            help: 'What to do when both inputs have a field of the same name.',
            fields: [
              { key: 'resolveClash', label: 'When field values clash', kind: 'select', default: 'preferLast', options: [{ value: 'preferInput1', label: 'Use input 1 version' }, { value: 'preferLast', label: 'Use input 2 version' }, { value: 'addSuffix', label: 'Add input number to field name' }], help: 'Which value wins.' },
              { key: 'mergeMode', label: 'Merging nested fields', kind: 'select', default: 'deepMerge', options: [{ value: 'deepMerge', label: 'Deep merge' }, { value: 'shallowMerge', label: 'Shallow merge' }], help: 'Deep merge joins nested objects field by field; shallow keeps one whole.' },
              { key: 'overrideEmpty', label: 'Overwrite empty values', kind: 'boolean', default: false, help: 'Let an empty value be replaced by the other input\'s value.' },
            ],
          },
          { key: 'disableDotNotation', label: 'Disable dot notation', kind: 'boolean', default: false, help: 'Treat "a.b" as one field name instead of a path.' },
          { key: 'fuzzyCompare', label: 'Fuzzy compare', kind: 'boolean', default: false, help: 'Treat 3 and "3" as equal.' },
          { key: 'includeUnpaired', label: 'Include any unpaired items', kind: 'boolean', default: false, help: 'In position mode, keep the extra items of the longer input.' },
          { key: 'multipleMatches', label: 'Multiple matches', kind: 'select', default: 'all', options: [{ value: 'all', label: 'Include all matches' }, { value: 'first', label: 'Include first match only' }], help: 'When an item matches several, keep all of them or only the first.' },
        ],
      },
    ],
  }),
  'core.splitInBatches': flow('Loop Over Items (Split in Batches)', 'repeat', 'Runs the steps on "loop" for a batch of items at a time; connect the last step back here. When no items are left, everything comes out of "done".', {
    n8nType: 'n8n-nodes-base.splitInBatches',
    ports: ['done', 'loop'],
    once: true,
    fields: [
      { key: 'batchSize', label: 'Batch size', kind: 'number', default: 1, min: 1, help: 'How many items go round the loop each time.' },
      { key: 'options', label: 'Options', kind: 'collection', default: {}, help: 'Extra settings.', fields: [{ key: 'reset', label: 'Reset', kind: 'boolean', default: false, help: 'Start again from the first batch every time this node runs.' }] },
    ],
  }),
  'core.wait': flow('Wait', 'player-pause', 'Pauses the run for a time, until a date, or until a webhook call comes in.', {
    n8nType: 'n8n-nodes-base.wait',
    ports: ['out'],
    fields: [
      {
        key: 'resume',
        label: 'Resume',
        kind: 'select',
        default: 'timeInterval',
        options: [
          { value: 'timeInterval', label: 'After time interval' },
          { value: 'specificTime', label: 'At specified time' },
          { value: 'webhook', label: 'On webhook call' },
          { value: 'form', label: 'On form submitted' },
        ],
        help: 'What ends the wait.',
      },
      { key: 'amount', label: 'Wait amount', kind: 'number', default: 1, min: 0, displayOptions: { show: { resume: ['timeInterval'] } }, help: 'How long to wait.' },
      { key: 'unit', label: 'Wait unit', kind: 'select', default: 'hours', options: TIME_UNITS, displayOptions: { show: { resume: ['timeInterval'] } }, help: 'The unit of the amount.' },
      { key: 'dateTime', label: 'Date and time', kind: 'datetime', displayOptions: { show: { resume: ['specificTime'] } }, help: 'When to continue.' },
      {
        key: 'httpMethod',
        label: 'HTTP method',
        kind: 'select',
        default: 'GET',
        displayOptions: { show: { resume: ['webhook'] } },
        options: ['DELETE', 'GET', 'HEAD', 'PATCH', 'POST', 'PUT'].map(m => ({ value: m, label: m })),
        help: 'The method the resuming call must use.',
      },
      {
        key: 'options',
        label: 'Options',
        kind: 'collection',
        default: {},
        displayOptions: { show: { resume: ['webhook'] } },
        help: 'Extra settings.',
        fields: [
          { key: 'webhookSuffix', label: 'Webhook suffix', kind: 'text', default: '', help: 'Added to the end of the resume URL.' },
          { key: 'responseCode', label: 'Response code', kind: 'number', default: 200, min: 100, max: 599, help: 'The status sent back to the caller.' },
          { key: 'ipWhitelist', label: 'IP(s) whitelist', kind: 'text', default: '', help: 'Only these IPs (comma separated) may resume the run.' },
          { key: 'noResponseBody', label: 'No response body', kind: 'boolean', default: false, help: 'Send an empty body.' },
        ],
      },
      { key: 'formTitle', label: 'Form Title', kind: 'text', default: '', placeholder: 'e.g. One more thing', displayOptions: { show: { resume: ['form'] } }, help: 'The heading of the form page.' },
      { key: 'formDescription', label: 'Form Description', kind: 'textarea', default: '', displayOptions: { show: { resume: ['form'] } }, help: 'Text shown under the title.' },
      { ...FORM_FIELDS, displayOptions: { show: { resume: ['form'] } }, help: 'One row per form field. The form is at {{ $execution.resumeFormUrl }}.' },
      {
        key: 'formOptions',
        label: 'Options',
        kind: 'collection',
        default: {},
        displayOptions: { show: { resume: ['form'] } },
        help: 'Extra settings.',
        fields: [
          { key: 'buttonLabel', label: 'Button Label', kind: 'text', default: 'Submit', help: 'The text on the submit button.' },
          { key: 'formSubmittedText', label: 'Text to Show', kind: 'text', default: 'Your response has been recorded', help: 'The thank-you message.' },
          { key: 'appendAttribution', label: 'Append Jeffi Stores Attribution', kind: 'boolean', default: true, help: 'Show a line saying the form is powered by a workflow.' },
          { key: 'customCss', label: 'Custom Form Styling', kind: 'textarea', default: '', help: 'CSS added to the form page.' },
        ],
      },
      { key: 'limitWaitTime', label: 'Limit wait time', kind: 'boolean', default: false, displayOptions: { show: { resume: ['webhook', 'form'] } }, help: 'Continue anyway if nothing arrives in time.' },
      {
        key: 'limitType',
        label: 'Limit type',
        kind: 'select',
        default: 'afterTimeInterval',
        displayOptions: { show: { resume: ['webhook', 'form'], limitWaitTime: [true] } },
        options: [
          { value: 'afterTimeInterval', label: 'After time interval' },
          { value: 'atSpecifiedTime', label: 'At specified time' },
        ],
        help: 'How the limit is set.',
      },
      { key: 'resumeAmount', label: 'Amount', kind: 'number', default: 1, min: 0, displayOptions: { show: { resume: ['webhook', 'form'], limitWaitTime: [true], limitType: ['afterTimeInterval'] } }, help: 'How long to wait at most.' },
      { key: 'resumeUnit', label: 'Unit', kind: 'select', default: 'hours', options: TIME_UNITS, displayOptions: { show: { resume: ['webhook', 'form'], limitWaitTime: [true], limitType: ['afterTimeInterval'] } }, help: 'The unit of the amount.' },
      { key: 'maxDateAndTime', label: 'Max date and time', kind: 'datetime', displayOptions: { show: { resume: ['webhook', 'form'], limitWaitTime: [true], limitType: ['atSpecifiedTime'] } }, help: 'The latest time to wait until.' },
    ],
    waits: true,
  }),
  'core.stopAndError': flow('Stop and Error', 'alert-octagon', 'Ends the run as failed with a message or an error object.', {
    n8nType: 'n8n-nodes-base.stopAndError',
    ports: [],
    fields: [
      { key: 'errorType', label: 'Error type', kind: 'select', default: 'errorMessage', options: [{ value: 'errorMessage', label: 'Error message' }, { value: 'errorObject', label: 'Error object' }], help: 'A text message, or a JSON object with the error details.' },
      { key: 'errorMessage', label: 'Error message', kind: 'text', default: '', displayOptions: { show: { errorType: ['errorMessage'] } }, help: 'The message shown for the failed run.' },
      { key: 'errorObject', label: 'Error object', kind: 'json', default: '', displayOptions: { show: { errorType: ['errorObject'] } }, help: 'A JSON object; its "message" is shown, the rest goes in the details.' },
    ],
  }),
  'core.noOp': flow('No Operation, do nothing', 'arrow-right', 'Passes the items straight on. Useful as a join point.', {
    n8nType: 'n8n-nodes-base.noOp',
    ports: ['out'],
    fields: [],
  }),
  'core.executeWorkflow': flow('Execute Workflow', 'player-play', 'Runs another workflow with these items and, if you choose, waits for what it returns.', {
    n8nType: 'n8n-nodes-base.executeWorkflow',
    ports: ['out'],
    fields: [
      { key: 'source', label: 'Source', kind: 'select', default: 'database', options: [{ value: 'database', label: 'Database' }, { value: 'parameter', label: 'Define below' }], help: 'Where the workflow comes from. Only saved workflows are supported here.' },
      { key: 'workflowId', label: 'Workflow', kind: 'workflow', required: true, displayOptions: { show: { source: ['database'] } }, help: 'The workflow to run; it must start with "Execute Workflow Trigger".' },
      { key: 'workflowInputs', label: 'Workflow inputs', kind: 'workflow_inputs', displayOptions: { show: { source: ['database'] } }, help: 'Values for the inputs the chosen workflow declares.' },
      { key: 'mode', label: 'Mode', kind: 'select', default: 'once', options: [{ value: 'once', label: 'Run once with all items' }, { value: 'each', label: 'Run once for each item' }], help: 'Call the workflow once with every item, or once per item.' },
      { key: 'options', label: 'Options', kind: 'collection', default: {}, help: 'Extra settings.', fields: [{ key: 'waitForSubWorkflow', label: 'Wait for sub-workflow completion', kind: 'boolean', default: true, help: 'Off: start it and carry on with the input items.' }] },
    ],
  }),
  'core.respondToWebhook': flow('Respond to Webhook', 'webhook', 'Answers the call that started this run (for a Webhook set to "Using Respond to Webhook node").', {
    n8nType: 'n8n-nodes-base.respondToWebhook',
    ports: ['out'],
    fields: [
      {
        key: 'respondWith',
        label: 'Respond with',
        kind: 'select',
        default: 'firstIncomingItem',
        options: [
          { value: 'allIncomingItems', label: 'All incoming items' },
          { value: 'binary', label: 'Binary file' },
          { value: 'firstIncomingItem', label: 'First incoming item' },
          { value: 'json', label: 'JSON' },
          { value: 'jwt', label: 'JWT token' },
          { value: 'noData', label: 'No data' },
          { value: 'redirect', label: 'Redirect' },
          { value: 'text', label: 'Text' },
        ],
        help: 'What the caller receives.',
      },
      { key: 'responseBody', label: 'Response body', kind: 'textarea', aiWrite: false, rows: 4, default: '', displayOptions: { show: { respondWith: ['json', 'text'] } }, help: 'The body: JSON for "JSON", plain text for "Text".' },
      { key: 'secret', label: 'JWT secret name', kind: 'text', secretName: true, displayOptions: { show: { respondWith: ['jwt'] } }, help: 'The name of the platform secret used to sign the token.' },
      { key: 'redirectURL', label: 'Redirect URL', kind: 'text', default: '', displayOptions: { show: { respondWith: ['redirect'] } }, help: 'Where to send the caller.' },
      { key: 'inputDataFieldName', label: 'Response data field name', kind: 'text', default: 'data', displayOptions: { show: { respondWith: ['binary'] } }, help: 'The binary field of the first item to send.' },
      {
        key: 'options',
        label: 'Options',
        kind: 'collection',
        default: {},
        help: 'Extra settings.',
        fields: [
          { key: 'responseCode', label: 'Response code', kind: 'number', default: 200, min: 100, max: 599, help: 'The HTTP status sent back.' },
          RESPONSE_HEADERS,
          { key: 'responseKey', label: 'Put response in field', kind: 'text', default: '', help: 'Wrap the response under this field name (all or first incoming item only).' },
        ],
      },
    ],
  }),
  'core.form': flow('Form', 'forms', 'A further page of a form started by "On form submission", or the screen shown at its end.', {
    n8nType: 'n8n-nodes-base.form',
    ports: ['out'],
    fields: [
      {
        key: 'operation',
        label: 'Page Type',
        kind: 'select',
        default: 'page',
        options: [
          { value: 'page', label: 'Next Form Page' },
          { value: 'completion', label: 'Form Ending' },
        ],
        help: 'Another page the person fills in, or what they see when the form is done.',
      },
      { ...FORM_FIELDS, displayOptions: { show: { operation: ['page'] } } },
      {
        key: 'respondWith',
        label: 'On n8n Form Submission',
        kind: 'select',
        default: 'text',
        displayOptions: { show: { operation: ['completion'] } },
        options: [
          { value: 'text', label: 'Show Completion Screen' },
          { value: 'redirect', label: 'Redirect to URL' },
          { value: 'showText', label: 'Show Text' },
        ],
        help: 'What the person sees at the end.',
      },
      { key: 'completionTitle', label: 'Completion Title', kind: 'text', default: '', required: true, displayOptions: { show: { operation: ['completion'], respondWith: ['text'] } }, help: 'The heading of the last screen.' },
      { key: 'completionMessage', label: 'Completion Message', kind: 'textarea', default: '', displayOptions: { show: { operation: ['completion'], respondWith: ['text'] } }, help: 'Text under the heading.' },
      { key: 'redirectUrl', label: 'URL', kind: 'text', default: '', required: true, placeholder: 'https://example.com', displayOptions: { show: { operation: ['completion'], respondWith: ['redirect'] } }, help: 'Where to send the person.' },
      { key: 'responseText', label: 'Text', kind: 'textarea', default: '', displayOptions: { show: { operation: ['completion'], respondWith: ['showText'] } }, help: 'Text or simple HTML shown as the last page.' },
      {
        key: 'options',
        label: 'Options',
        kind: 'collection',
        default: {},
        help: 'Extra settings.',
        fields: [
          { key: 'formTitle', label: 'Form Title', kind: 'text', default: '', help: 'The heading of the page (the browser tab title on the ending).' },
          { key: 'formDescription', label: 'Form Description', kind: 'textarea', default: '', help: 'Text shown under the title.' },
          { key: 'buttonLabel', label: 'Button Label', kind: 'text', default: 'Submit', help: 'The text on the submit button.' },
          { key: 'customCss', label: 'Custom Form Styling', kind: 'textarea', default: '', help: 'CSS added to the page.' },
        ],
      },
    ],
  }),
  'core.executionData': flow('Execution Data', 'database', 'Saves values on the run so you can find it later in the executions list.', {
    n8nType: 'n8n-nodes-base.executionData',
    ports: ['out'],
    fields: [
      {
        key: 'dataToSave',
        label: 'Data to save',
        kind: 'fixed_collection',
        wrap: 'values',
        help: 'One row per value.',
        fields: [
          { key: 'key', label: 'Key', kind: 'text', default: '', help: 'The name to search by.' },
          { key: 'value', label: 'Value', kind: 'text', default: '', help: 'The value to keep.' },
        ],
      },
    ],
  }),
}
