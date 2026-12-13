// n8n trigger nodes for the items engine. Executors: items/nodes/triggers.ts.

import type { FieldSpec, NodeSpec } from './types'


const trig = (label: string, icon: string, description: string, rest: Omit<NodeSpec, 'label' | 'icon' | 'description' | 'category' | 'app' | 'group' | 'items' | 'trigger' | 'ports' | 'needsContact'>): NodeSpec => ({
  label,
  icon,
  description,
  category: 'trigger',
  app: 'Core',
  group: 'Triggers',
  items: true,
  trigger: true,
  once: true,
  needsContact: false,
  ports: ['out'],
  ...rest,
})

const SCHEDULE_FIELDS = [
  { value: 'seconds', label: 'Seconds' },
  { value: 'minutes', label: 'Minutes' },
  { value: 'hours', label: 'Hours' },
  { value: 'days', label: 'Days' },
  { value: 'weeks', label: 'Weeks' },
  { value: 'months', label: 'Months' },
  { value: 'cronExpression', label: 'Custom (Cron)' },
]

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((label, i) => ({ value: String(i), label }))

const POLL_MODES = [
  { value: 'everyMinute', label: 'Every Minute' },
  { value: 'everyHour', label: 'Every Hour' },
  { value: 'everyDay', label: 'Every Day' },
  { value: 'everyWeek', label: 'Every Week' },
  { value: 'everyMonth', label: 'Every Month' },
  { value: 'everyX', label: 'Every X' },
  { value: 'custom', label: 'Custom' },
]

const interval = (key: string, label: string, def: number, field: string): FieldSpec => ({ key, label, kind: 'number', default: def, min: 1, displayOptions: { show: { field: [field] } }, help: `Run every this many ${field}.` })

const RESPONSE_HEADERS: FieldSpec = {
  key: 'responseHeaders',
  label: 'Response headers',
  kind: 'fixed_collection',
  wrap: 'entries',
  help: 'Headers sent back to the caller.',
  fields: [
    { key: 'name', label: 'Name', kind: 'text', default: '', help: 'The header name.' },
    { key: 'value', label: 'Value', kind: 'text', default: '', help: 'The header value.' },
  ],
}

const FORM_FIELD_TYPES = ['text', 'textarea', 'number', 'email', 'password', 'date', 'dropdown', 'checkbox', 'radio', 'file', 'hiddenField', 'html'].map(v => ({
  value: v,
  label: { text: 'Text', textarea: 'Textarea', number: 'Number', email: 'Email', password: 'Password', date: 'Date', dropdown: 'Dropdown List', checkbox: 'Checkboxes', radio: 'Radio Buttons', file: 'File', hiddenField: 'Hidden Field', html: 'Custom HTML' }[v] as string,
}))
/** The elements of a form page, shared by the Form Trigger and a Wait on form submitted. */
export const FORM_FIELDS: FieldSpec = {
  key: 'formFields',
  label: 'Form Elements',
  kind: 'fixed_collection',
  wrap: 'values',
  help: 'One row per form field.',
  fields: [
    { key: 'fieldLabel', label: 'Field Name', kind: 'text', default: '', displayOptions: { hide: { fieldType: ['html', 'hiddenField'] } }, help: 'The label shown, and the name of the field in the result.' },
    { key: 'fieldType', label: 'Element Type', kind: 'select', default: 'text', options: FORM_FIELD_TYPES, help: 'The kind of input.' },
    { key: 'placeholder', label: 'Placeholder', kind: 'text', default: '', displayOptions: { show: { fieldType: ['text', 'textarea', 'number', 'email', 'password'] } }, help: 'A hint shown inside the empty field.' },
    { key: 'requiredField', label: 'Required Field', kind: 'boolean', default: false, displayOptions: { hide: { fieldType: ['html', 'hiddenField'] } }, help: 'The form cannot be sent without it.' },
    { key: 'fieldOptions', label: 'Field Options', kind: 'fixed_collection', wrap: 'values', displayOptions: { show: { fieldType: ['dropdown', 'checkbox', 'radio'] } }, help: 'The choices.', fields: [{ key: 'option', label: 'Option', kind: 'text', default: '', help: 'One choice.' }] },
    { key: 'multiselect', label: 'Multiple Choice', kind: 'boolean', default: false, displayOptions: { show: { fieldType: ['dropdown'] } }, help: 'Allow picking several choices.' },
    { key: 'acceptFileTypes', label: 'Accepted File Types', kind: 'text', default: '', placeholder: '.jpg, .png', displayOptions: { show: { fieldType: ['file'] } }, help: 'File extensions allowed, comma separated.' },
    { key: 'multipleFiles', label: 'Multiple Files', kind: 'boolean', default: true, displayOptions: { show: { fieldType: ['file'] } }, help: 'Allow uploading several files.' },
    { key: 'html', label: 'HTML', kind: 'code', language: 'html', rows: 6, default: '', displayOptions: { show: { fieldType: ['html'] } }, help: 'HTML shown in the form.' },
    { key: 'fieldName', label: 'Field Name', kind: 'text', default: '', displayOptions: { show: { fieldType: ['hiddenField'] } }, help: 'The name of the hidden field in the result.' },
    { key: 'fieldValue', label: 'Field Value', kind: 'text', default: '', displayOptions: { show: { fieldType: ['hiddenField'] } }, help: 'The value it always carries.' },
  ],
}

export const CORE_TRIGGER_NODES: Record<string, NodeSpec> = {
  'core.manualTrigger': trig('Manual Trigger', 'player-play', 'Starts the workflow when you press "Execute workflow" in the editor.', {
    n8nType: 'n8n-nodes-base.manualTrigger',
    fields: [],
  }),

  'core.scheduleTrigger': trig('Schedule Trigger', 'clock', 'Starts the workflow on a schedule: every few seconds, minutes, hours, days, weeks or months, or by a cron expression.', {
    n8nType: 'n8n-nodes-base.scheduleTrigger',
    fields: [
      {
        key: 'rule',
        label: 'Trigger Rules',
        kind: 'fixed_collection',
        wrap: 'interval',
        default: { interval: [{ field: 'days', daysInterval: 1, triggerAtHour: 0, triggerAtMinute: 0 }] },
        help: 'When to run. Add several rules to run at several times. Times use the workflow time zone.',
        fields: [
          { key: 'field', label: 'Trigger Interval', kind: 'select', default: 'days', options: SCHEDULE_FIELDS, help: 'The unit of the schedule.' },
          interval('secondsInterval', 'Seconds Between Triggers', 30, 'seconds'),
          interval('minutesInterval', 'Minutes Between Triggers', 10, 'minutes'),
          interval('hoursInterval', 'Hours Between Triggers', 1, 'hours'),
          interval('daysInterval', 'Days Between Triggers', 1, 'days'),
          interval('weeksInterval', 'Weeks Between Triggers', 1, 'weeks'),
          interval('monthsInterval', 'Months Between Triggers', 1, 'months'),
          { key: 'triggerAtDay', label: 'Trigger on Weekdays', kind: 'multiselect', default: ['0'], options: WEEKDAYS, displayOptions: { show: { field: ['weeks'] } }, help: 'The days of the week to run on.' },
          { key: 'triggerAtDayOfMonth', label: 'Trigger at Day of Month', kind: 'number', default: 1, min: 1, max: 31, displayOptions: { show: { field: ['months'] } }, help: 'The day of the month, 1 to 31.' },
          { key: 'triggerAtHour', label: 'Trigger at Hour', kind: 'number', default: 0, min: 0, max: 23, displayOptions: { show: { field: ['days', 'weeks', 'months'] } }, help: 'The hour, 0 to 23.' },
          { key: 'triggerAtMinute', label: 'Trigger at Minute', kind: 'number', default: 0, min: 0, max: 59, displayOptions: { show: { field: ['hours', 'days', 'weeks', 'months'] } }, help: 'The minute, 0 to 59.' },
          { key: 'expression', label: 'Expression', kind: 'text', default: '', placeholder: '0 9 * * 1-5', displayOptions: { show: { field: ['cronExpression'] } }, help: 'A cron expression: minute hour day-of-month month day-of-week (a seconds field may come first).' },
        ],
      },
    ],
  }),

  'core.rssFeedReadTrigger': trig('RSS Feed Trigger', 'rss', 'Starts the workflow when an RSS or Atom feed has new entries, checking it on a schedule.', {
    n8nType: 'n8n-nodes-base.rssFeedReadTrigger',
    fields: [
      {
        key: 'pollTimes',
        label: 'Poll Times',
        kind: 'fixed_collection',
        wrap: 'item',
        default: { item: [{ mode: 'everyMinute' }] },
        help: 'When to check the feed. Times use the workflow time zone.',
        fields: [
          { key: 'mode', label: 'Mode', kind: 'select', default: 'everyDay', options: POLL_MODES, help: 'How often to check.' },
          { key: 'hour', label: 'Hour', kind: 'number', default: 14, min: 0, max: 23, displayOptions: { show: { mode: ['everyDay', 'everyWeek', 'everyMonth'] } }, help: 'The hour, 0 to 23.' },
          { key: 'minute', label: 'Minute', kind: 'number', default: 0, min: 0, max: 59, displayOptions: { show: { mode: ['everyHour', 'everyDay', 'everyWeek', 'everyMonth'] } }, help: 'The minute, 0 to 59.' },
          { key: 'dayOfMonth', label: 'Day of Month', kind: 'number', default: 1, min: 1, max: 31, displayOptions: { show: { mode: ['everyMonth'] } }, help: 'The day of the month, 1 to 31.' },
          { key: 'weekday', label: 'Weekday', kind: 'select', default: '1', options: WEEKDAYS, displayOptions: { show: { mode: ['everyWeek'] } }, help: 'The day of the week.' },
          { key: 'value', label: 'Value', kind: 'number', default: 2, min: 1, max: 1000, displayOptions: { show: { mode: ['everyX'] } }, help: 'How many units between checks.' },
          { key: 'unit', label: 'Unit', kind: 'select', default: 'hours', options: [{ value: 'minutes', label: 'Minutes' }, { value: 'hours', label: 'Hours' }], displayOptions: { show: { mode: ['everyX'] } }, help: 'The unit of the value.' },
          { key: 'cronExpression', label: 'Cron Expression', kind: 'text', default: '* * * * *', placeholder: '0 9 * * 1-5', displayOptions: { show: { mode: ['custom'] } }, help: 'minute hour day-of-month month day-of-week (a seconds field may come first).' },
        ],
      },
      { key: 'feedUrl', label: 'Feed URL', kind: 'text', required: true, default: '', placeholder: 'https://example.com/feed.xml', help: 'The feed address. The first check only notes the time; later checks start a run with the entries published since.' },
    ],
  }),

  'core.chatTrigger': trig('Chat Trigger', 'message-circle', 'Starts the workflow when someone sends a chat message: in the editor\'s chat, on the hosted chat page, or from a chat widget on your site.', {
    n8nType: '@n8n/n8n-nodes-langchain.chatTrigger',
    fields: [
      { key: 'public', label: 'Make Chat Publicly Available', kind: 'boolean', default: false, help: 'Off: only the editor\'s chat reaches it. On: the chat address answers while the workflow is active.' },
      { key: 'mode', label: 'Mode', kind: 'select', default: 'hostedChat', options: [{ value: 'hostedChat', label: 'Hosted Chat' }, { value: 'webhook', label: 'Embedded Chat' }], displayOptions: { show: { public: [true] } }, help: 'Hosted: a chat page at the chat address. Embedded: your own widget posts messages to it.' },
      { key: 'initialMessages', label: 'Initial Message(s)', kind: 'textarea', default: 'Hi there!\nHow can I help you today?', displayOptions: { show: { public: [true], mode: ['hostedChat'] } }, help: 'Shown when the chat opens, one message per line.' },
      {
        key: 'options',
        label: 'Options',
        kind: 'collection',
        default: {},
        help: 'How the chat looks and answers.',
        fields: [
          { key: 'allowedOrigins', label: 'Allowed Origins (CORS)', kind: 'text', default: '*', help: 'Sites whose pages may call the chat, comma-separated. * allows any.' },
          { key: 'responseMode', label: 'Response Mode', kind: 'select', default: 'lastNode', options: [{ value: 'lastNode', label: 'When Last Node Finishes' }, { value: 'responseNode', label: "Using 'Respond to Webhook' Node" }], help: 'Which node\'s output becomes the reply. The reply shows the output, text or message field.' },
          { key: 'title', label: 'Title', kind: 'text', default: 'Hi there!', help: 'The hosted chat\'s heading.' },
          { key: 'subtitle', label: 'Subtitle', kind: 'text', default: 'Start a chat. We are here to help you.', help: 'The line under the heading.' },
          { key: 'inputPlaceholder', label: 'Input Placeholder', kind: 'text', default: 'Type your question..', help: 'The hint in the message box.' },
          { key: 'showWelcomeScreen', label: 'Show Welcome Screen', kind: 'boolean', default: false, help: 'Open with a button that starts the conversation.' },
          { key: 'getStarted', label: 'Start Conversation Button Text', kind: 'text', default: 'New Conversation', help: 'The welcome screen\'s button.' },
          { key: 'customCss', label: 'Custom Chat Styling', kind: 'code', language: 'markdown', rows: 8, default: '', help: 'CSS added to the hosted page.' },
        ],
      },
    ],
  }),

  'core.webhook': trig('Webhook', 'webhook', 'Starts the workflow when a web address of this workflow is called.', {
    n8nType: 'n8n-nodes-base.webhook',
    fields: [
      { key: 'httpMethod', label: 'HTTP Method', kind: 'select', default: 'GET', options: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].map(m => ({ value: m, label: m })), help: 'The method callers must use.' },
      { key: 'path', label: 'Path', kind: 'text', required: true, default: '', placeholder: 'my-hook', help: 'The last part of the webhook address.' },
      { key: 'authentication', label: 'Authentication', kind: 'select', default: 'none', options: [{ value: 'none', label: 'None' }, { value: 'basicAuth', label: 'Basic Auth' }, { value: 'headerAuth', label: 'Header Auth' }, { value: 'jwtAuth', label: 'JWT Auth' }], help: 'How callers prove who they are; the secret lives in a connection.' },
      { key: 'connectionId', label: 'Connection', kind: 'connection', displayOptions: { show: { authentication: ['basicAuth', 'headerAuth', 'jwtAuth'] } }, help: 'The workflow connection that holds the credentials callers must send.' },
      {
        key: 'responseMode',
        label: 'Respond',
        kind: 'select',
        default: 'onReceived',
        options: [
          { value: 'onReceived', label: 'Immediately' },
          { value: 'lastNode', label: 'When Last Node Finishes' },
          { value: 'responseNode', label: "Using 'Respond to Webhook' Node" },
        ],
        help: 'When the caller gets its answer.',
      },
      { key: 'responseCode', label: 'Response Code', kind: 'number', default: 200, min: 100, max: 599, displayOptions: { hide: { responseMode: ['responseNode'] } }, help: 'The HTTP status sent back.' },
      {
        key: 'responseData',
        label: 'Response Data',
        kind: 'select',
        default: 'firstEntryJson',
        displayOptions: { show: { responseMode: ['lastNode'] } },
        options: [
          { value: 'allEntries', label: 'All Entries' },
          { value: 'firstEntryJson', label: 'First Entry JSON' },
          { value: 'firstEntryBinary', label: 'First Entry Binary' },
          { value: 'noData', label: 'No Response Body' },
        ],
        help: 'What the last node returns to the caller.',
      },
      {
        key: 'options',
        label: 'Options',
        kind: 'collection',
        default: {},
        help: 'Extra settings.',
        fields: [
          { key: 'allowedOrigins', label: 'Allowed Origins (CORS)', kind: 'text', default: '*', help: 'Web origins allowed to call from a browser, comma separated.' },
          { key: 'binaryPropertyName', label: 'Field Name for Binary Data', kind: 'text', default: 'data', help: 'The binary field that holds an uploaded file.' },
          { key: 'ignoreBots', label: 'Ignore Bots', kind: 'boolean', default: false, help: 'Ignore requests from link-preview bots and crawlers.' },
          { key: 'ipWhitelist', label: 'IP(s) Whitelist', kind: 'text', default: '', help: 'Only these IPs (comma separated) may call.' },
          { key: 'noResponseBody', label: 'No Response Body', kind: 'boolean', default: false, help: 'Send an empty body.' },
          { key: 'rawBody', label: 'Raw Body', kind: 'boolean', default: false, help: 'Keep the body as received, without parsing it.' },
          { key: 'responseContentType', label: 'Response Content-Type', kind: 'text', default: '', placeholder: 'application/json', help: 'The Content-Type of the answer.' },
          RESPONSE_HEADERS,
          { key: 'responsePropertyName', label: 'Property Name', kind: 'text', default: 'data', help: 'Return only this field of the first item.' },
        ],
      },
    ],
  }),

  'core.formTrigger': trig('On form submission', 'forms', 'Shows a form on a web page and starts the workflow when someone submits it.', {
    n8nType: 'n8n-nodes-base.formTrigger',
    fields: [
      { key: 'formTitle', label: 'Form Title', kind: 'text', default: '', placeholder: 'e.g. Contact us', help: 'The heading of the form page.' },
      { key: 'formDescription', label: 'Form Description', kind: 'textarea', default: '', help: 'Text shown under the title.' },
      FORM_FIELDS,
      {
        key: 'responseMode',
        label: 'Respond When',
        kind: 'select',
        default: 'onReceived',
        options: [
          { value: 'onReceived', label: 'Form Is Submitted' },
          { value: 'lastNode', label: 'Workflow Finishes' },
          { value: 'responseNode', label: "Using 'Respond to Webhook' Node" },
        ],
        help: 'When the person sees the thank-you page.',
      },
      {
        key: 'options',
        label: 'Options',
        kind: 'collection',
        default: {},
        help: 'Extra settings.',
        fields: [
          { key: 'appendAttribution', label: 'Append Jeffi Stores Attribution', kind: 'boolean', default: true, help: 'Show a line saying the form is powered by a workflow.' },
          { key: 'buttonLabel', label: 'Button Label', kind: 'text', default: 'Submit', help: 'The text on the submit button.' },
          { key: 'path', label: 'Form Path', kind: 'text', default: '', help: 'The last part of the form address.' },
          {
            key: 'respondWithOptions',
            label: 'Form Response',
            kind: 'fixed_collection',
            wrap: 'values',
            multiple: false,
            help: 'What the person sees after sending.',
            fields: [
              { key: 'respondWith', label: 'Respond With', kind: 'select', default: 'text', options: [{ value: 'text', label: 'Form Submitted Text' }, { value: 'redirect', label: 'Redirect URL' }], help: 'A message, or another page.' },
              { key: 'formSubmittedText', label: 'Text to Show', kind: 'text', default: 'Your response has been recorded', displayOptions: { show: { respondWith: ['text'] } }, help: 'The thank-you message.' },
              { key: 'redirectUrl', label: 'URL to Redirect to', kind: 'text', default: '', displayOptions: { show: { respondWith: ['redirect'] } }, help: 'Where to send the person.' },
            ],
          },
          { key: 'ignoreBots', label: 'Ignore Bots', kind: 'boolean', default: false, help: 'Ignore link-preview bots and crawlers.' },
          { key: 'useWorkflowTimezone', label: "Use Workflow Timezone", kind: 'boolean', default: false, help: 'Stamp the submission time in the workflow time zone.' },
          { key: 'customCss', label: 'Custom Form Styling', kind: 'code', language: 'markdown', rows: 8, default: '', help: 'CSS for the form page.' },
        ],
      },
    ],
  }),

  'core.executeWorkflowTrigger': trig('When Executed by Another Workflow', 'login', 'Starts the workflow when another workflow runs it with Execute Workflow.', {
    n8nType: 'n8n-nodes-base.executeWorkflowTrigger',
    fields: [
      {
        key: 'inputSource',
        label: 'Input Data Mode',
        kind: 'select',
        default: 'workflowInputs',
        options: [
          { value: 'workflowInputs', label: 'Define Using Fields Below' },
          { value: 'jsonExample', label: 'Define Using JSON Example' },
          { value: 'passthrough', label: 'Accept All Data' },
        ],
        help: 'Which data the caller must send.',
      },
      {
        key: 'workflowInputs',
        label: 'Workflow Input Fields',
        kind: 'fixed_collection',
        wrap: 'values',
        displayOptions: { show: { inputSource: ['workflowInputs'] } },
        help: 'One row per input.',
        fields: [
          { key: 'name', label: 'Name', kind: 'text', default: '', help: 'The input name.' },
          { key: 'type', label: 'Type', kind: 'select', default: 'string', options: ['any', 'string', 'number', 'boolean', 'array', 'object'].map(v => ({ value: v, label: v === 'any' ? 'Allow Any Type' : v[0].toUpperCase() + v.slice(1) })), help: 'The kind of value; incoming values are converted to it.' },
        ],
      },
      { key: 'jsonExample', label: 'JSON Example', kind: 'json', default: '{\n  "example": "value"\n}', displayOptions: { show: { inputSource: ['jsonExample'] } }, help: 'An example of the data; its fields and their types become the inputs.' },
    ],
  }),

  'core.errorTrigger': trig('Error Trigger', 'alert-triangle', 'Starts this workflow when another workflow that names it as its error workflow fails.', {
    n8nType: 'n8n-nodes-base.errorTrigger',
    fields: [],
  }),
}
