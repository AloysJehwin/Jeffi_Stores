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

export const CONNECTOR_NODES: Record<string, NodeSpec> = {
  'slack.message': {
    label: 'Slack message',
    category: 'integration',
    description: 'Posts a message to a Slack channel through an incoming webhook.',
    ports: ['ok', 'error'],
    outputs: OUTPUTS,
    fields: [webhookField('SLACK_WEBHOOK_URL', 'hooks.slack.com'), { key: 'text', label: 'Message', kind: 'textarea', required: true }],
  },
  'discord.message': {
    label: 'Discord message',
    category: 'integration',
    description: 'Posts a message to a Discord channel through a webhook.',
    ports: ['ok', 'error'],
    outputs: OUTPUTS,
    fields: [webhookField('DISCORD_WEBHOOK_URL', 'discord.com/api/webhooks'), { key: 'text', label: 'Message', kind: 'textarea', required: true, help: 'Discord keeps the first 2000 characters.' }],
  },
  'teams.message': {
    label: 'Microsoft Teams message',
    category: 'integration',
    description: 'Posts a message to a Teams channel through a workflow or connector webhook.',
    ports: ['ok', 'error'],
    outputs: OUTPUTS,
    fields: [webhookField('TEAMS_WEBHOOK_URL', '*.webhook.office.com or *.logic.azure.com (Power Automate)'), { key: 'title', label: 'Title', kind: 'text' }, { key: 'text', label: 'Message', kind: 'textarea', required: true }],
  },
  'telegram.message': {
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
