import { TOOL_FIELDS } from './ops'
import type { FieldSpec, NodeSpec } from './types'

// Chat and sheet connectors: the webhook URL, bot token or service-account key is a platform secret ({{secrets.NAME}}).

const OUTPUTS = [
  { key: 'ok', type: 'boolean', help: 'True when the app accepted it.' },
  { key: 'status', type: 'number', help: 'The HTTP status the app answered with.' },
  { key: 'error', type: 'string', help: 'The failure (missing_secret:NAME, http_<status>…), on the error exit.' },
] as const

const SECRET_HELP = 'Use a platform secret: {{secrets.NAME}} reads WORKFLOW_SECRET_NAME.'

const webhookField = (name: string, hosts: string): FieldSpec => ({
  key: 'webhook',
  label: 'Webhook URL',
  kind: 'text',
  required: true,
  default: `{{secrets.${name}}}`,
  help: `${hosts} only. ${SECRET_HELP}`,
})


export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const

// n8n's HTTP Request. Same key and the same executor as the older http.request (nodes/http.ts): a node saved before `bodyMode` existed
// has none, and keeps sending the run as JSON. This entry replaces the one in integration.ts (the later spread wins).
const HTTP_REQUEST: NodeSpec = {
  label: 'HTTP Request',
  app: 'Core',
  icon: 'world-www',
  category: 'integration',
  description: 'Calls an https URL (your API, n8n, Zapier) with a method, query, headers and a body. The JSON answer is kept as this node’s output.',
  ports: ['ok', 'error'],
  usableAsTool: true,
  toolDescription: 'Calls an https URL and reads the answer.',
  outputs: [
    { key: 'ok', type: 'boolean', help: 'True for a 2xx answer.' },
    { key: 'status', type: 'number', help: 'The HTTP status.' },
    { key: 'body', type: 'object', help: 'The parsed answer (JSON or text).' },
    { key: 'error', type: 'string', help: 'http_<status> or the failure, on the error exit.' },
  ],
  fields: [
    { key: 'method', label: 'Method', kind: 'select', default: 'POST', options: HTTP_METHODS.map(m => ({ value: m, label: m })) },
    { key: 'url', label: 'URL (https)', kind: 'text', required: true },
    { key: 'connectionId', label: 'Connection', kind: 'connection', help: 'Optional. A connection from Settings → Connections; it adds the auth when the request is sent.' },
    { key: 'query', label: 'Query parameters', kind: 'args', help: 'Name and value pairs added to the URL.' },
    { key: 'headers', label: 'Headers', kind: 'args', help: 'Values may use {{secrets.NAME}}: WORKFLOW_SECRET_NAME in the platform secrets.' },
    {
      key: 'bodyMode',
      label: 'Body',
      kind: 'select',
      default: 'envelope',
      options: [
        { value: 'envelope', label: 'The run as JSON, plus extra fields' },
        { value: 'json', label: 'JSON I write' },
        { value: 'form', label: 'Form fields' },
        { value: 'raw', label: 'Raw text' },
        { value: 'none', label: 'No body' },
      ],
      help: 'A GET or DELETE sends no body whatever this says.',
    },
    { key: 'body', label: 'Extra body fields', kind: 'args', help: 'Added to the run’s JSON, or sent as the form fields.', displayOptions: { show: { bodyMode: ['envelope', 'form'] } } },
    { key: 'json', label: 'JSON body', kind: 'json', help: 'An object or list, like {"order": "{{trigger.data.order}}"}.', displayOptions: { show: { bodyMode: ['json'] } } },
    { key: 'raw', label: 'Raw body', kind: 'textarea', aiWrite: false, displayOptions: { show: { bodyMode: ['raw'] } } },
    { key: 'contentType', label: 'Content type', kind: 'text', default: 'text/plain', displayOptions: { show: { bodyMode: ['raw'] } } },
    { key: 'sendInDryRun', label: 'Send in dry runs', kind: 'boolean', default: false, help: 'A dry run sends GET requests only; turn this on for a request that changes nothing.' },
    ...TOOL_FIELDS,
  ],
}

export const CONNECTOR_NODES: Record<string, NodeSpec> = {
  'http.request': HTTP_REQUEST,
  'slack.message': {
    deprecated: { replacedBy: 'slack' },
    label: 'Slack message',
    category: 'integration',
    description: 'Posts a message to a Slack channel through an incoming webhook.',
    ports: ['ok', 'error'],
    outputs: OUTPUTS,
    fields: [webhookField('SLACK_WEBHOOK_URL', 'hooks.slack.com'), { key: 'text', label: 'Message', kind: 'textarea', required: true }],
  },
  'discord.message': {
    deprecated: { replacedBy: 'discord' },
    label: 'Discord message',
    category: 'integration',
    description: 'Posts a message to a Discord channel through a webhook.',
    ports: ['ok', 'error'],
    outputs: OUTPUTS,
    fields: [webhookField('DISCORD_WEBHOOK_URL', 'discord.com/api/webhooks'), { key: 'text', label: 'Message', kind: 'textarea', required: true, help: 'Discord keeps the first 2000 characters.' }],
  },
  'teams.message': {
    deprecated: { replacedBy: 'ms_teams' },
    label: 'Microsoft Teams message',
    category: 'integration',
    description: 'Posts a message to a Teams channel through a workflow or connector webhook.',
    ports: ['ok', 'error'],
    outputs: OUTPUTS,
    fields: [webhookField('TEAMS_WEBHOOK_URL', '*.webhook.office.com or *.logic.azure.com (Power Automate)'), { key: 'title', label: 'Title', kind: 'text' }, { key: 'text', label: 'Message', kind: 'textarea', required: true }],
  },
  'telegram.message': {
    deprecated: { replacedBy: 'telegram' },
    label: 'Telegram message',
    category: 'integration',
    description: 'Sends a message from your Telegram bot to a chat or channel.',
    ports: ['ok', 'error'],
    outputs: OUTPUTS,
    fields: [
      { key: 'botToken', label: 'Bot token', kind: 'text', required: true, default: '{{secrets.TELEGRAM_BOT_TOKEN}}', help: `From @BotFather. ${SECRET_HELP}` },
      { key: 'chatId', label: 'Chat ID', kind: 'text', required: true, help: 'A chat number like -1001234567890, or @channelname.' },
      { key: 'text', label: 'Message', kind: 'textarea', required: true },
    ],
  },
  'sheets.append': {
    deprecated: { replacedBy: 'google.sheets' },
    label: 'Google Sheets: add row',
    category: 'integration',
    description: 'Adds one row to a Google Sheet, one value per column in the order listed. Share the sheet with the service account’s email.',
    ports: ['ok', 'error'],
    outputs: OUTPUTS,
    fields: [
      { key: 'credentials', label: 'Service-account key', kind: 'text', required: true, default: '{{secrets.GOOGLE_SERVICE_ACCOUNT_JSON}}', help: `The key’s JSON. ${SECRET_HELP}` },
      { key: 'spreadsheetId', label: 'Spreadsheet ID', kind: 'text', required: true, help: 'The long part of the sheet’s URL, between /d/ and /edit.' },
      { key: 'sheet', label: 'Sheet (tab) name', kind: 'text', default: 'Sheet1' },
      { key: 'values', label: 'Row values', kind: 'args', help: 'Column name to value; added left to right in this order. A value starting with = is kept as text.' },
    ],
  },
}
