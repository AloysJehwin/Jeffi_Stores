import { forOps, serviceFields, TOOL_FIELDS } from './ops'
import type { FieldSpec, NodeSpec, OperationSpec } from './types'

// Gmail and Google Calendar: nodes, two polling triggers and three agent tools. Every one takes a Google connection (Settings →
// Connections: a service account, or a refresh token for a personal account); keys never go in a node. Browser-safe: no imports
// beyond the types.

const CONNECTION: FieldSpec = { key: 'connectionId', label: 'Google connection', kind: 'connection', required: true, help: 'A Google connection from Settings → Connections (service account or refresh token).' }
const CAL: FieldSpec = { key: 'calendarId', label: 'Calendar', kind: 'text', default: 'primary', help: 'primary, or the id of a calendar shared with the connection (an email-like id).' }
const TZ: FieldSpec = { key: 'timezone', label: 'Time zone', kind: 'text', default: 'Asia/Kolkata', help: 'An IANA zone; India time by default. A time with an offset (…+05:30) keeps its own.' }
const WEEKDAYS = [
  { value: 'mon', label: 'Monday' },
  { value: 'tue', label: 'Tuesday' },
  { value: 'wed', label: 'Wednesday' },
  { value: 'thu', label: 'Thursday' },
  { value: 'fri', label: 'Friday' },
  { value: 'sat', label: 'Saturday' },
  { value: 'sun', label: 'Sunday' },
] as const
const UPDATES: FieldSpec = {
  key: 'sendUpdates',
  label: 'Tell the guests',
  kind: 'select',
  default: 'all',
  options: [
    { value: 'all', label: 'Email all guests' },
    { value: 'externalOnly', label: 'Email guests outside the calendar’s domain' },
    { value: 'none', label: 'Do not email' },
  ],
}
const BODY_TYPE: FieldSpec = {
  key: 'bodyType',
  label: 'Body is',
  kind: 'select',
  default: 'text',
  options: [
    { value: 'text', label: 'Plain text' },
    { value: 'html', label: 'HTML' },
  ],
}
const ATTACHMENTS: FieldSpec = { key: 'attachments', label: 'Attachments', kind: 'text', help: 'A list of files from an earlier step, e.g. {{json.files}}: each { filename, mimeType, contentBase64 } (or content for text). Up to 5 files, 5 MB in all.' }
const MESSAGE_ID: FieldSpec = { key: 'messageId', label: 'Message id', kind: 'text', required: true, help: 'e.g. {{nodes.search.messages.0.id}} or {{trigger.data.id}}.' }
const EVENT_ID: FieldSpec = { key: 'eventId', label: 'Event id', kind: 'text', required: true, help: 'e.g. {{nodes.book.eventId}}.' }

const OK_FAIL = ['ok', 'failed'] as const
const BASE_OUT = [
  { key: 'ok', type: 'boolean', help: 'True when Google accepted it.' },
  { key: 'status', type: 'number', help: 'The HTTP status Google answered with, on the failed exit.' },
  { key: 'error', type: 'string', help: 'The failure (connection_required, missing_secret:NAME, http_<status>…), on the failed exit.' },
] as const
const EVENT_OUT = [
  { key: 'eventId', type: 'string', help: 'The event id.' },
  { key: 'title', type: 'string', help: 'The event title.' },
  { key: 'start', type: 'string', help: 'When it starts (ISO).' },
  { key: 'end', type: 'string', help: 'When it ends (ISO).' },
  { key: 'attendees', type: 'array', help: 'The guests’ emails.' },
  { key: 'htmlLink', type: 'string', help: 'The event in Google Calendar.' },
  { key: 'meetLink', type: 'string', help: 'The Google Meet link, if it has one.' },
] as const
const MESSAGE_OUT = [
  { key: 'id', type: 'string', help: 'The message id.' },
  { key: 'threadId', type: 'string', help: 'The thread id.' },
  { key: 'from', type: 'string', help: 'Who sent it.' },
  { key: 'to', type: 'string', help: 'Who it went to.' },
  { key: 'subject', type: 'string', help: 'The subject.' },
  { key: 'date', type: 'string', help: 'The Date header.' },
  { key: 'snippet', type: 'string', help: 'The first words.' },
  { key: 'labels', type: 'array', help: 'Its label ids.' },
] as const

const FILLER: FieldSpec = { key: 'filler', label: 'Filler line', kind: 'text', help: 'Said while the tool runs, on calls in the language it is written in' }
const TIMEOUT: FieldSpec = { key: 'timeoutSeconds', label: 'Time limit (seconds)', kind: 'number' }
const SLOT_FIELDS: FieldSpec[] = [
  { key: 'calendars', label: 'Calendars to check', kind: 'text', default: 'primary', help: 'Comma or line separated ids; a slot must be free in all of them.' },
  { key: 'workStart', label: 'Work starts', kind: 'text', default: '09:00', help: 'HH:MM, in the time zone below.' },
  { key: 'workEnd', label: 'Work ends', kind: 'text', default: '18:00', help: 'HH:MM.' },
  { key: 'workDays', label: 'Work days', kind: 'multiselect', options: WEEKDAYS, default: ['mon', 'tue', 'wed', 'thu', 'fri'] },
  { key: 'slotMinutes', label: 'Slot length (minutes)', kind: 'number', default: 30 },
  { key: 'days', label: 'Look ahead (days)', kind: 'number', default: 7, help: 'Up to 30.' },
  { key: 'noticeMinutes', label: 'Minimum notice (minutes)', kind: 'number', default: 60, help: 'No slot starts sooner than this.' },
  TZ,
]


// ---- the n8n-style service nodes: Gmail, Google Calendar, Google Sheets (each usable as an agent's tool) ----

const GMAIL_OPERATIONS: readonly OperationSpec[] = [
  { value: 'send', label: 'Send', resource: 'message', description: 'Sends an email from the connected Gmail account.', ports: OK_FAIL, outputs: [...BASE_OUT, { key: 'messageId', help: 'The sent message id.' }, { key: 'threadId', help: 'The thread it started.' }] },
  { value: 'reply', label: 'Reply', resource: 'message', description: 'Replies to a message in its thread.', ports: OK_FAIL, outputs: [...BASE_OUT, { key: 'messageId', help: 'The reply’s message id.' }, { key: 'threadId', help: 'The thread.' }] },
  { value: 'get', label: 'Get', resource: 'message', description: 'Reads one message: sender, subject, text and attachment names.', ports: OK_FAIL, outputs: [...BASE_OUT, ...MESSAGE_OUT, { key: 'text', help: 'The message text (first 20,000 characters).' }, { key: 'attachments', help: 'Each { filename, mimeType, size }.' }] },
  { value: 'search', label: 'Search', resource: 'message', description: 'Finds messages with a Gmail search, newest first.', ports: OK_FAIL, outputs: [...BASE_OUT, { key: 'count', help: 'How many messages matched.' }, { key: 'messages', help: 'Each { id, threadId, from, to, subject, date, snippet, labels }.' }] },
  { value: 'mark_read', label: 'Mark read or unread', resource: 'message', description: 'Marks a message read or unread.', ports: OK_FAIL, outputs: [...BASE_OUT, { key: 'messageId', help: 'The message.' }, { key: 'labels', help: 'Its label ids now.' }] },
  { value: 'add', label: 'Add labels', resource: 'label', description: 'Adds labels to a message.', ports: OK_FAIL, outputs: [...BASE_OUT, { key: 'messageId', help: 'The message.' }, { key: 'labels', help: 'Its label ids now.' }] },
  { value: 'remove', label: 'Remove labels', resource: 'label', description: 'Removes labels from a message.', ports: OK_FAIL, outputs: [...BASE_OUT, { key: 'messageId', help: 'The message.' }, { key: 'labels', help: 'Its label ids now.' }] },
]

const CALENDAR_OPERATIONS: readonly OperationSpec[] = [
  { value: 'create', label: 'Create', resource: 'event', description: 'Creates an event with guests and an optional Google Meet link.', ports: OK_FAIL, outputs: [...BASE_OUT, ...EVENT_OUT] },
  { value: 'get', label: 'Get', resource: 'event', description: 'Reads one event.', ports: OK_FAIL, outputs: [...BASE_OUT, ...EVENT_OUT] },
  { value: 'update', label: 'Update', resource: 'event', description: 'Changes an event; only the fields you fill in change.', ports: OK_FAIL, outputs: [...BASE_OUT, ...EVENT_OUT] },
  { value: 'delete', label: 'Delete', resource: 'event', description: 'Cancels an event and tells the guests.', ports: OK_FAIL, outputs: [...BASE_OUT, { key: 'eventId', help: 'The event.' }, { key: 'alreadyGone', help: 'True when it was gone already.' }] },
  { value: 'list', label: 'List', resource: 'event', description: 'Lists the events in a range, in time order.', ports: OK_FAIL, outputs: [...BASE_OUT, { key: 'count', help: 'How many events.' }, { key: 'events', help: 'Each { eventId, title, start, end, attendees, htmlLink, meetLink }.' }] },
  { value: 'find_slots', label: 'Find free slots', resource: 'availability', description: 'Gives the first free slots inside working hours, from the calendars’ free/busy.', ports: ['ok', 'no_slots', 'failed'], outputs: [...BASE_OUT, { key: 'count', help: 'How many slots.' }, { key: 'timezone', help: 'The zone the slots’ labels are in.' }, { key: 'slots', help: 'Each { start, end, label }: start and end are ISO, label is local time.' }] },
]

const EVENT_OPS = ['create', 'get', 'update', 'delete', 'list']
const SLOT_FIELDS_FOR_OP: FieldSpec[] = SLOT_FIELDS.map(f => ({ ...f, displayOptions: forOps(['find_slots']) }))

const SHEETS_OPERATIONS: readonly OperationSpec[] = [
  { value: 'append_row', label: 'Append row', description: 'Adds one row to a Google Sheet, one value per column in the order listed.', ports: ['ok', 'error'], outputs: [{ key: 'ok', type: 'boolean', help: 'True when Google accepted the row.' }, { key: 'status', type: 'number', help: 'The HTTP status Google answered with.' }, { key: 'error', type: 'string', help: 'The failure, on the error exit.' }] },
]

const GOOGLE_SERVICE_NODES: Record<string, NodeSpec> = {
  'google.gmail': {
    label: 'Gmail',
    app: 'Gmail',
    icon: 'brand-gmail',
    category: 'google',
    description: 'Send, reply to, read, search and label email in a connected Gmail account.',
    ports: OK_FAIL,
    resources: [
      { value: 'message', label: 'Message' },
      { value: 'label', label: 'Label' },
    ],
    operations: GMAIL_OPERATIONS,
    usableAsTool: true,
    toolDescription: 'Works with email in the business Gmail account.',
    fields: [
      CONNECTION,
      ...serviceFields({ resources: [{ value: 'message', label: 'Message' }, { value: 'label', label: 'Label' }], operations: GMAIL_OPERATIONS }),
      { key: 'to', label: 'To', kind: 'text', required: true, help: 'One or more addresses, separated by commas.', displayOptions: forOps(['send']) },
      { key: 'cc', label: 'Cc', kind: 'text', displayOptions: forOps(['send']) },
      { key: 'bcc', label: 'Bcc', kind: 'text', displayOptions: forOps(['send']) },
      { key: 'subject', label: 'Subject', kind: 'text', required: true, displayOptions: forOps(['send']) },
      { ...BODY_TYPE, displayOptions: forOps(['send', 'reply']) },
      { key: 'body', label: 'Body', kind: 'textarea', required: true, displayOptions: forOps(['send', 'reply']) },
      { key: 'replyTo', label: 'Reply-to', kind: 'text', displayOptions: forOps(['send']) },
      { key: 'replyAll', label: 'Reply to all', kind: 'boolean', default: false, displayOptions: forOps(['reply']) },
      { ...ATTACHMENTS, displayOptions: forOps(['send', 'reply']) },
      { ...MESSAGE_ID, displayOptions: forOps(['reply', 'get', 'mark_read', 'add', 'remove']) },
      { key: 'query', label: 'Search', kind: 'text', required: true, help: 'Gmail search, e.g. from:orders@example.com is:unread newer_than:2d.', displayOptions: forOps(['search']) },
      { key: 'maxResults', label: 'Most results', kind: 'number', default: 10, help: 'Up to 50.', displayOptions: forOps(['search']) },
      { key: 'state', label: 'Mark as', kind: 'select', default: 'read', options: [{ value: 'read', label: 'Read' }, { value: 'unread', label: 'Unread' }], displayOptions: forOps(['mark_read']) },
      { key: 'labels', label: 'Labels', kind: 'labels', required: true, help: 'Label names or ids, like STARRED or Label_12.', displayOptions: forOps(['add', 'remove']) },
      ...TOOL_FIELDS,
    ],
  },
  'google.calendar': {
    label: 'Google Calendar',
    app: 'Google Calendar',
    icon: 'brand-google',
    category: 'google',
    description: 'Create, read, change and cancel events, and find free slots, in a connected Google Calendar.',
    ports: OK_FAIL,
    resources: [
      { value: 'event', label: 'Event' },
      { value: 'availability', label: 'Availability' },
    ],
    operations: CALENDAR_OPERATIONS,
    usableAsTool: true,
    toolDescription: 'Works with the business Google Calendar.',
    fields: [
      CONNECTION,
      ...serviceFields({ resources: [{ value: 'event', label: 'Event' }, { value: 'availability', label: 'Availability' }], operations: CALENDAR_OPERATIONS }),
      { ...CAL, displayOptions: forOps(EVENT_OPS) },
      { key: 'title', label: 'Title', kind: 'text', required: true, displayOptions: forOps(['create']) },
      { key: 'title', label: 'Title', kind: 'text', displayOptions: forOps(['update']) },
      { ...EVENT_ID, displayOptions: forOps(['get', 'update', 'delete']) },
      { key: 'description', label: 'Description', kind: 'textarea', displayOptions: forOps(['create', 'update']) },
      { key: 'location', label: 'Location', kind: 'text', displayOptions: forOps(['create', 'update']) },
      { key: 'start', label: 'Starts', kind: 'datetime', required: true, help: 'Like 2026-12-08T17:00, in the time zone below.', displayOptions: forOps(['create']) },
      { key: 'start', label: 'Starts', kind: 'datetime', help: 'With no end, the event keeps its length.', displayOptions: forOps(['update']) },
      { key: 'end', label: 'Ends', kind: 'datetime', help: 'Empty: the start plus the length below.', displayOptions: forOps(['create']) },
      { key: 'end', label: 'Ends', kind: 'datetime', displayOptions: forOps(['update']) },
      { key: 'durationMinutes', label: 'Length (minutes)', kind: 'number', default: 30, displayOptions: forOps(['create']) },
      { ...TZ, displayOptions: forOps(['create', 'update', 'list']) },
      { key: 'attendees', label: 'Guests', kind: 'text', help: 'Email addresses, separated by commas. On update this replaces the guest list.', displayOptions: forOps(['create', 'update']) },
      { key: 'meet', label: 'Add a Google Meet link', kind: 'boolean', default: false, displayOptions: forOps(['create']) },
      {
        key: 'reminders',
        label: 'Reminders',
        kind: 'select',
        default: 'default',
        options: [
          { value: 'default', label: 'The calendar’s default' },
          { value: 'none', label: 'None' },
          { value: 'custom', label: 'A pop-up before the start' },
        ],
        displayOptions: forOps(['create']),
      },
      { key: 'reminderMinutes', label: 'Remind (minutes before)', kind: 'number', default: 30, displayOptions: { show: { operation: ['create'], reminders: ['custom'] } } },
      { ...UPDATES, displayOptions: forOps(['create', 'update', 'delete']) },
      { key: 'checkFree', label: 'Check the slot is free first', kind: 'boolean', default: false, help: 'Looks at free/busy before booking and fails with slot_taken if someone else has it.', displayOptions: forOps(['create']) },
      { key: 'calendars', label: 'Calendars that must be free', kind: 'text', help: 'Comma or line separated; empty: just the calendar above.', displayOptions: { show: { operation: ['create'], checkFree: [true] } } },
      { key: 'from', label: 'From', kind: 'datetime', help: 'Empty: now.', displayOptions: forOps(['list']) },
      { key: 'to', label: 'Until', kind: 'datetime', help: 'Empty: a week after the start.', displayOptions: forOps(['list']) },
      { key: 'query', label: 'Text to find', kind: 'text', displayOptions: forOps(['list']) },
      { key: 'maxResults', label: 'Most events', kind: 'number', default: 25, help: 'Up to 100.', displayOptions: forOps(['list']) },
      { key: 'from', label: 'Look from', kind: 'datetime', help: 'Empty: now.', displayOptions: forOps(['find_slots']) },
      ...SLOT_FIELDS_FOR_OP,
      { key: 'count', label: 'How many slots', kind: 'number', default: 3, help: 'The first N; up to 20.', displayOptions: forOps(['find_slots']) },
      ...TOOL_FIELDS,
    ],
  },
  'google.sheets': {
    label: 'Google Sheets',
    app: 'Google Sheets',
    icon: 'brand-google-drive',
    category: 'google',
    description: 'Adds a row to a Google Sheet, signed in with a Google connection or a service-account key. Share the sheet with that account.',
    ports: ['ok', 'error'],
    operations: SHEETS_OPERATIONS,
    usableAsTool: true,
    toolDescription: 'Adds rows to a Google Sheet.',
    fields: [
      ...serviceFields({ operations: SHEETS_OPERATIONS }),
      {
        key: 'auth',
        label: 'Sign in with',
        kind: 'select',
        default: 'connection',
        options: [
          { value: 'connection', label: 'A Google connection' },
          { value: 'service_account', label: 'A service-account key' },
        ],
      },
      { ...CONNECTION, displayOptions: { show: { auth: ['connection'] } } },
      { key: 'credentialsSecret', label: 'Service-account key secret', kind: 'text', secretName: true, required: true, default: 'GOOGLE_SERVICE_ACCOUNT_JSON', help: 'The name of the platform secret that holds the key’s JSON (WORKFLOW_SECRET_<NAME>). Share the sheet with the service account’s email.', displayOptions: { show: { auth: ['service_account'] } } },
      { key: 'spreadsheetId', label: 'Spreadsheet ID', kind: 'text', required: true, help: 'The long part of the sheet’s URL, between /d/ and /edit.' },
      { key: 'sheet', label: 'Sheet (tab) name', kind: 'text', default: 'Sheet1' },
      { key: 'values', label: 'Row values', kind: 'args', help: 'Column name to value; added left to right in this order. A value starting with = is kept as text.' },
      ...TOOL_FIELDS,
    ],
  },
}

export const GOOGLE_NODES: Record<string, NodeSpec> = {
  ...GOOGLE_SERVICE_NODES,
  // ---- Gmail ----
  'gmail.send': {
    deprecated: { replacedBy: 'google.gmail' },
    label: 'Gmail: send email',
    category: 'google',
    description: 'Sends an email from the connected Gmail account.',
    ports: OK_FAIL,
    outputs: [...BASE_OUT, { key: 'messageId', type: 'string', help: 'The sent message id.' }, { key: 'threadId', type: 'string', help: 'The thread it started.' }],
    fields: [
      CONNECTION,
      { key: 'to', label: 'To', kind: 'text', required: true, help: 'One or more addresses, separated by commas.' },
      { key: 'cc', label: 'Cc', kind: 'text' },
      { key: 'bcc', label: 'Bcc', kind: 'text' },
      { key: 'subject', label: 'Subject', kind: 'text', required: true },
      BODY_TYPE,
      { key: 'body', label: 'Body', kind: 'textarea', required: true },
      { key: 'replyTo', label: 'Reply-to', kind: 'text' },
      ATTACHMENTS,
    ],
  },
  'gmail.reply': {
    deprecated: { replacedBy: 'google.gmail' },
    label: 'Gmail: reply in thread',
    category: 'google',
    description: 'Replies to a message in its thread.',
    ports: OK_FAIL,
    outputs: [...BASE_OUT, { key: 'messageId', type: 'string', help: 'The reply’s message id.' }, { key: 'threadId', type: 'string', help: 'The thread.' }],
    fields: [CONNECTION, MESSAGE_ID, BODY_TYPE, { key: 'body', label: 'Reply', kind: 'textarea', required: true }, { key: 'replyAll', label: 'Reply to all', kind: 'boolean', default: false }, ATTACHMENTS],
  },
  'gmail.search': {
    deprecated: { replacedBy: 'google.gmail' },
    label: 'Gmail: search messages',
    category: 'google',
    description: 'Finds messages with a Gmail search, newest first.',
    ports: OK_FAIL,
    outputs: [...BASE_OUT, { key: 'count', type: 'number', help: 'How many messages matched.' }, { key: 'messages', type: 'array', help: 'Each { id, threadId, from, to, subject, date, snippet, labels }.' }],
    fields: [
      CONNECTION,
      { key: 'query', label: 'Search', kind: 'text', required: true, help: 'Gmail search, e.g. from:orders@example.com is:unread newer_than:2d.' },
      { key: 'maxResults', label: 'Most results', kind: 'number', default: 10, help: 'Up to 50.' },
    ],
  },
  'gmail.get': {
    deprecated: { replacedBy: 'google.gmail' },
    label: 'Gmail: get message',
    category: 'google',
    description: 'Reads one message: sender, subject, text and attachment names.',
    ports: OK_FAIL,
    outputs: [...BASE_OUT, ...MESSAGE_OUT, { key: 'text', type: 'string', help: 'The message text (first 20,000 characters).' }, { key: 'attachments', type: 'array', help: 'Each { filename, mimeType, size }.' }],
    fields: [CONNECTION, MESSAGE_ID],
  },
  'gmail.label': {
    deprecated: { replacedBy: 'google.gmail' },
    label: 'Gmail: add or remove label',
    category: 'google',
    description: 'Adds or removes labels on a message.',
    ports: OK_FAIL,
    outputs: [...BASE_OUT, { key: 'messageId', type: 'string', help: 'The message.' }, { key: 'labels', type: 'array', help: 'Its label ids now.' }],
    fields: [CONNECTION, MESSAGE_ID, { key: 'add', label: 'Add labels', kind: 'labels' }, { key: 'remove', label: 'Remove labels', kind: 'labels' }],
  },
  'gmail.mark_read': {
    deprecated: { replacedBy: 'google.gmail' },
    label: 'Gmail: mark read or unread',
    category: 'google',
    description: 'Marks a message read or unread.',
    ports: OK_FAIL,
    outputs: [...BASE_OUT, { key: 'messageId', type: 'string', help: 'The message.' }, { key: 'labels', type: 'array', help: 'Its label ids now.' }],
    fields: [
      CONNECTION,
      MESSAGE_ID,
      {
        key: 'state',
        label: 'Mark as',
        kind: 'select',
        default: 'read',
        options: [
          { value: 'read', label: 'Read' },
          { value: 'unread', label: 'Unread' },
        ],
      },
    ],
  },
  'trigger.gmail': {
    label: 'Gmail Trigger',
    app: 'Gmail',
    icon: 'brand-gmail',
    category: 'google',
    description: 'Runs for each new message that matches a Gmail search, checked every 5 minutes.',
    ports: ['out'],
    trigger: true,
    needsContact: false,
    fields: [CONNECTION, { key: 'query', label: 'Search', kind: 'text', default: 'in:inbox is:unread', help: 'Gmail search, e.g. to:orders@example.com or label:leads.' }],
    outputs: [...MESSAGE_OUT, { key: 'text', help: 'The message text (first 20,000 characters).' }, { key: 'attachments', help: 'Each { filename, mimeType, size }.' }],
  },

  // ---- Calendar ----
  'calendar.create': {
    deprecated: { replacedBy: 'google.calendar' },
    label: 'Calendar: create event',
    category: 'google',
    description: 'Creates an event with guests and an optional Google Meet link.',
    ports: OK_FAIL,
    outputs: [...BASE_OUT, ...EVENT_OUT],
    fields: [
      CONNECTION,
      CAL,
      { key: 'title', label: 'Title', kind: 'text', required: true },
      { key: 'description', label: 'Description', kind: 'textarea' },
      { key: 'location', label: 'Location', kind: 'text' },
      { key: 'start', label: 'Starts', kind: 'datetime', required: true, help: 'Like 2026-12-08T17:00, in the time zone below.' },
      { key: 'end', label: 'Ends', kind: 'datetime', help: 'Empty: the start plus the length below.' },
      { key: 'durationMinutes', label: 'Length (minutes)', kind: 'number', default: 30 },
      TZ,
      { key: 'attendees', label: 'Guests', kind: 'text', help: 'Email addresses, separated by commas.' },
      { key: 'meet', label: 'Add a Google Meet link', kind: 'boolean', default: false },
      {
        key: 'reminders',
        label: 'Reminders',
        kind: 'select',
        default: 'default',
        options: [
          { value: 'default', label: 'The calendar’s default' },
          { value: 'none', label: 'None' },
          { value: 'custom', label: 'A pop-up before the start' },
        ],
      },
      { key: 'reminderMinutes', label: 'Remind (minutes before)', kind: 'number', default: 30, showIf: { key: 'reminders', in: ['custom'] } },
      UPDATES,
    ],
  },
  'calendar.update': {
    deprecated: { replacedBy: 'google.calendar' },
    label: 'Calendar: update event',
    category: 'google',
    description: 'Changes an event; only the fields you fill in change.',
    ports: OK_FAIL,
    outputs: [...BASE_OUT, ...EVENT_OUT],
    fields: [
      CONNECTION,
      CAL,
      EVENT_ID,
      { key: 'title', label: 'Title', kind: 'text' },
      { key: 'description', label: 'Description', kind: 'textarea' },
      { key: 'location', label: 'Location', kind: 'text' },
      { key: 'start', label: 'Starts', kind: 'datetime', help: 'With no end, the event keeps its length.' },
      { key: 'end', label: 'Ends', kind: 'datetime' },
      TZ,
      { key: 'attendees', label: 'Guests', kind: 'text', help: 'Replaces the guest list.' },
      UPDATES,
    ],
  },
  'calendar.cancel': {
    deprecated: { replacedBy: 'google.calendar' },
    label: 'Calendar: cancel event',
    category: 'google',
    description: 'Cancels an event and tells the guests.',
    ports: OK_FAIL,
    outputs: [...BASE_OUT, { key: 'eventId', type: 'string', help: 'The event.' }, { key: 'alreadyGone', type: 'boolean', help: 'True when it was gone already.' }],
    fields: [CONNECTION, CAL, EVENT_ID, UPDATES],
  },
  'calendar.get': {
    deprecated: { replacedBy: 'google.calendar' },
    label: 'Calendar: get event',
    category: 'google',
    description: 'Reads one event.',
    ports: OK_FAIL,
    outputs: [...BASE_OUT, ...EVENT_OUT],
    fields: [CONNECTION, CAL, EVENT_ID],
  },
  'calendar.list': {
    deprecated: { replacedBy: 'google.calendar' },
    label: 'Calendar: list events',
    category: 'google',
    description: 'Lists the events in a range, in time order.',
    ports: OK_FAIL,
    outputs: [...BASE_OUT, { key: 'count', type: 'number', help: 'How many events.' }, { key: 'events', type: 'array', help: 'Each { eventId, title, start, end, attendees, htmlLink, meetLink }.' }],
    fields: [
      CONNECTION,
      CAL,
      { key: 'from', label: 'From', kind: 'datetime', help: 'Empty: now.' },
      { key: 'to', label: 'Until', kind: 'datetime', help: 'Empty: a week after the start.' },
      { key: 'query', label: 'Text to find', kind: 'text' },
      { key: 'maxResults', label: 'Most events', kind: 'number', default: 25, help: 'Up to 100.' },
      TZ,
    ],
  },
  'calendar.find_slots': {
    deprecated: { replacedBy: 'google.calendar' },
    label: 'Calendar: find free slots',
    category: 'google',
    description: 'Gives the first free slots inside working hours, from the calendars’ free/busy.',
    ports: ['ok', 'no_slots', 'failed'],
    outputs: [...BASE_OUT, { key: 'count', type: 'number', help: 'How many slots.' }, { key: 'timezone', type: 'string', help: 'The zone the slots’ labels are in.' }, { key: 'slots', type: 'array', help: 'Each { start, end, label }: start and end are ISO, label is local time.' }],
    fields: [
      CONNECTION,
      { key: 'from', label: 'Look from', kind: 'datetime', help: 'Empty: now.' },
      ...SLOT_FIELDS,
      { key: 'count', label: 'How many slots', kind: 'number', default: 3, help: 'The first N; up to 20.' },
    ],
  },
  'trigger.calendar': {
    label: 'Google Calendar Trigger',
    app: 'Google Calendar',
    icon: 'brand-google',
    category: 'google',
    description: 'Runs for an event about to start, or for each new event, checked every 5 minutes.',
    ports: ['out'],
    trigger: true,
    needsContact: false,
    fields: [
      CONNECTION,
      CAL,
      {
        key: 'mode',
        label: 'Run when',
        kind: 'select',
        default: 'starting_soon',
        options: [
          { value: 'starting_soon', label: 'An event is about to start' },
          { value: 'new_event', label: 'A new event is added' },
        ],
      },
      { key: 'minutesBefore', label: 'Minutes before the start', kind: 'number', default: 15, showIf: { key: 'mode', in: ['starting_soon'] }, help: 'Use at least 5: the calendar is checked every 5 minutes.' },
    ],
    outputs: [...EVENT_OUT.map(o => ({ key: o.key, help: o.help })), { key: 'description', help: 'The event description.' }, { key: 'location', help: 'Where it is.' }, { key: 'calendarId', help: 'The calendar it is on.' }],
  },
}

// ---- agent tools ----

const toolWaits = (extra: FieldSpec[]): FieldSpec[] => [...extra, FILLER, { ...TIMEOUT, default: 8 }]

export const GOOGLE_TOOL_NODES: Record<string, NodeSpec> = {
  'tool.calendar.find_slots': {
    deprecated: { replacedBy: 'google.calendar' },
    label: 'Find free slots',
    category: 'tool',
    description: 'Lets the agent look up free times in your calendar and offer them.',
    ports: [],
    subNode: 'tool',
    fields: toolWaits([CONNECTION, ...SLOT_FIELDS, { key: 'count', label: 'Slots to offer', kind: 'number', default: 3 }]),
  },
  'tool.calendar.book': {
    deprecated: { replacedBy: 'google.calendar' },
    label: 'Book a slot',
    category: 'tool',
    description: 'Lets the agent book a free slot and invite the person.',
    ports: [],
    subNode: 'tool',
    fields: toolWaits([
      CONNECTION,
      CAL,
      { key: 'title', label: 'Event title', kind: 'text', default: 'Demo call' },
      { key: 'description', label: 'Event description', kind: 'textarea' },
      { key: 'durationMinutes', label: 'Length (minutes)', kind: 'number', default: 30 },
      TZ,
      { key: 'calendars', label: 'Calendars that must be free', kind: 'text', help: 'Comma or line separated; empty: just the calendar above.' },
      { key: 'meet', label: 'Add a Google Meet link', kind: 'boolean', default: true },
      { key: 'notify', label: 'Email the invite', kind: 'select', default: 'all', options: [{ value: 'all', label: 'Yes' }, { value: 'none', label: 'No' }] },
    ]),
  },
  'tool.gmail.send': {
    deprecated: { replacedBy: 'google.gmail' },
    label: 'Send an email',
    category: 'tool',
    description: 'Lets the agent email someone from your Gmail account, for example a summary of the call.',
    ports: [],
    subNode: 'tool',
    fields: [
      CONNECTION,
      { key: 'to', label: 'To', kind: 'text', help: 'A fixed recipient. Empty: the agent asks the person for an address.' },
      { key: 'subject', label: 'Subject', kind: 'text', help: 'Empty: the agent writes it.' },
      { key: 'cc', label: 'Cc', kind: 'text' },
      { key: 'replyTo', label: 'Reply-to', kind: 'text' },
      FILLER,
      { ...TIMEOUT, default: 8 },
      {
        key: 'runtime',
        label: 'Runs',
        kind: 'select',
        default: 'background',
        options: [
          { value: 'wait', label: 'While the caller waits' },
          { value: 'background', label: 'In the background' },
        ],
        help: 'In the background the agent hears "started" at once and is told the result when it ends.',
      },
    ],
  },
}

const GOOGLE_TOOL_META = new Set(['filler', 'timeoutSeconds', 'runtime', 'cancelOnInterrupt'])
const TOOL_KEY: Record<string, string> = { 'tool.calendar.find_slots': 'calendar.find_slots', 'tool.calendar.book': 'calendar.book', 'tool.gmail.send': 'gmail.send' }

export const isGoogleTool = (type: string): boolean => Object.prototype.hasOwnProperty.call(TOOL_KEY, type)

const obj = (properties: Record<string, unknown>, required: string[]) => ({ type: 'object', properties, required, additionalProperties: false })

/** The custom tool a tool.calendar.* or tool.gmail.send node compiles to: its name, what the model sees and the settings it runs with. */
export function googleToolSpec(type: string, c: Record<string, unknown>): { name: string; description: string; inputSchema: Record<string, unknown>; config: Record<string, unknown> } | null {
  const tool = TOOL_KEY[type]
  if (!tool) return null
  const config: Record<string, unknown> = { tool }
  for (const [k, v] of Object.entries(c)) if (!GOOGLE_TOOL_META.has(k)) config[k] = typeof v === 'string' ? v.slice(0, 2000) : v
  if (tool === 'calendar.find_slots') {
    return {
      name: 'find_free_slots',
      description: 'Looks up free times in the calendar for a meeting. Call it when the person wants to book; offer two or three of the results.',
      inputSchema: obj({ after: { type: 'string', description: 'Earliest date to look from, YYYY-MM-DD. Leave out to start from now.' } }, []),
      config,
    }
  }
  if (tool === 'calendar.book') {
    return {
      name: 'book_slot',
      description: 'Books one of the free slots the person chose. Pass the start value exactly as find_free_slots gave it.',
      inputSchema: obj(
        {
          start: { type: 'string', description: 'The start value of the chosen slot.' },
          attendee_email: { type: 'string', description: 'The person’s email address, so the invite reaches them. Leave out if they do not want one.' },
          attendee_name: { type: 'string', description: 'The person’s name.' },
        },
        ['start']
      ),
      config,
    }
  }
  const fixedTo = typeof c.to === 'string' && c.to.trim() !== ''
  const fixedSubject = typeof c.subject === 'string' && c.subject.trim() !== ''
  return {
    name: 'send_email',
    description: 'Sends an email from the business account, for example a short summary of this call.',
    inputSchema: obj(
      {
        ...(fixedTo ? {} : { to: { type: 'string', description: 'The recipient’s email address.' } }),
        ...(fixedSubject ? {} : { subject: { type: 'string', description: 'The subject line.' } }),
        body: { type: 'string', description: 'The email text.' },
      },
      [...(fixedTo ? [] : ['to']), ...(fixedSubject ? [] : ['subject']), 'body']
    ),
    config,
  }
}
