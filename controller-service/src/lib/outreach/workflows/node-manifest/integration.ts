import { serviceFields, TOOL_FIELDS } from './ops'
import type { FieldSpec, NodeSpec, OperationSpec } from './types'

// Chat apps (Slack, Telegram, Discord, Microsoft Teams): one node each, posting through the app's webhook or bot. The webhook URL or
// bot token is a platform secret ({{secrets.NAME}}) and never offered to a model.
const CHAT_PORTS = ['out', 'error'] as const
const CHAT_OPERATIONS: readonly OperationSpec[] = [{ value: 'send_message', label: 'Send message', description: 'Posts a message.' }]
const CHAT_OUTPUTS = [
  { key: 'ok', type: 'boolean', help: 'True when the app accepted it.' },
  { key: 'status', type: 'number', help: 'The HTTP status the app answered with.' },
  { key: 'error', type: 'string', help: 'The failure (missing_secret:NAME, http_<status>…), on the error exit.' },
] as const
const SECRET_HELP = 'Use a platform secret: {{secrets.NAME}} reads WORKFLOW_SECRET_NAME.'

const webhookField = (name: string, hosts: string): FieldSpec => ({ key: 'webhook', label: 'Webhook URL', kind: 'text', required: true, default: `{{secrets.${name}}}`, fromAI: false, help: `${hosts} only. ${SECRET_HELP}` })
const textField = (help?: string): FieldSpec => ({ key: 'text', label: 'Message', kind: 'textarea', required: true, ...(help ? { help } : {}) })

const chatApp = (o: { label: string; icon: string; description: string; fields: readonly FieldSpec[] }): NodeSpec => ({
  label: o.label,
  category: 'integration',
  description: o.description,
  app: o.label,
  icon: o.icon,
  ports: CHAT_PORTS,
  outputs: CHAT_OUTPUTS,
  usableAsTool: true,
  toolDescription: `Posts a message to ${o.label}.`,
  operations: CHAT_OPERATIONS,
  fields: [...serviceFields({ operations: CHAT_OPERATIONS }), ...o.fields, ...TOOL_FIELDS],
})

export const INTEGRATION_NODES: Record<string, NodeSpec> = {
  tool: {
    label: 'Run a tool',
    category: 'integration',
    description: 'Runs any outreach tool (order lookup, review link, support ticket…) with the arguments you give.',
    ports: ['ok', 'error'],
    fields: [
      { key: 'tool', label: 'Tool', kind: 'tool', required: true },
      { key: 'args', label: 'Arguments', kind: 'args' },
    ],
  },
  slack: chatApp({
    label: 'Slack',
    icon: 'brand-slack',
    description: 'Posts a message to a Slack channel through an incoming webhook.',
    fields: [webhookField('SLACK_WEBHOOK_URL', 'hooks.slack.com'), textField()],
  }),
  telegram: chatApp({
    label: 'Telegram',
    icon: 'brand-telegram',
    description: 'Sends a message from your Telegram bot to a chat or channel.',
    fields: [
      { key: 'botToken', label: 'Bot token', kind: 'text', required: true, default: '{{secrets.TELEGRAM_BOT_TOKEN}}', fromAI: false, help: `From @BotFather. ${SECRET_HELP}` },
      { key: 'chatId', label: 'Chat ID', kind: 'text', required: true, help: 'A chat number like -1001234567890, or @channelname.' },
      textField(),
    ],
  }),
  discord: chatApp({
    label: 'Discord',
    icon: 'brand-discord',
    description: 'Posts a message to a Discord channel through a webhook.',
    fields: [webhookField('DISCORD_WEBHOOK_URL', 'discord.com/api/webhooks'), textField('Discord keeps the first 2000 characters.')],
  }),
  ms_teams: chatApp({
    label: 'Microsoft Teams',
    icon: 'brand-teams',
    description: 'Posts a message to a Teams channel through a workflow or connector webhook.',
    fields: [webhookField('TEAMS_WEBHOOK_URL', '*.webhook.office.com or *.logic.azure.com (Power Automate)'), { key: 'title', label: 'Title', kind: 'text' }, textField()],
  }),
}
