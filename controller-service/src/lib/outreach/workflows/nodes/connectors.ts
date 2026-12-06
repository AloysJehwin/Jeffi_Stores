import { allowedHostsHelp, webhookAllowed, type ChatApp } from './connector-hosts'
import { ConnectorRefused, excerpt, failed, logSend, post, resolveField, textOf } from './connector-send'
import type { NodeContext, NodeExecutor } from './types'

// slack.message, discord.message, teams.message, telegram.message: a staff-channel post through the app's own webhook or bot.
// The webhook URL or bot token is a {{secrets.NAME}} (kept unrendered in the config, resolved here, scrubbed from every
// output and log line). A literal one is accepted if it is on the app's host. A test run posts like a live one.

interface Message {
  url: string
  body: unknown
  host: string
}

interface App {
  label: string
  /** The config field that holds the webhook URL or token. */
  secretField: 'webhook' | 'botToken'
  build(secret: string, ctx: NodeContext, text: string): Message
}

const BOT_TOKEN = /^\d{3,}:[A-Za-z0-9_-]{20,}$/

function webhook(app: ChatApp, payload: (ctx: NodeContext, text: string, url: URL) => unknown, max: number): App['build'] {
  return (secret, ctx, text) => {
    if (!webhookAllowed(app, secret)) throw new ConnectorRefused('host_not_allowed', `The webhook must be an https URL on ${allowedHostsHelp(app)}`)
    const url = new URL(secret)
    return { url: secret, host: url.host, body: payload(ctx, text.slice(0, max), url) }
  }
}

const teamsBody = (ctx: NodeContext, text: string, url: URL): unknown => {
  const title = textOf(ctx.config.title).slice(0, 200)
  // A Power Automate workflow takes an Adaptive Card message; the older Office 365 connector takes a MessageCard.
  if (url.hostname.toLowerCase().endsWith('.logic.azure.com')) {
    const blocks = [...(title ? [{ type: 'TextBlock', text: title, weight: 'Bolder', size: 'Medium', wrap: true }] : []), { type: 'TextBlock', text, wrap: true }]
    return { type: 'message', attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', contentUrl: null, content: { $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', type: 'AdaptiveCard', version: '1.4', body: blocks } }] }
  }
  return { '@type': 'MessageCard', '@context': 'http://schema.org/extensions', summary: title || text.slice(0, 80), ...(title ? { title } : {}), text }
}

const APPS: Record<string, App> = {
  slack: { label: 'Slack', secretField: 'webhook', build: webhook('slack', (_c, text) => ({ text }), 40_000) },
  discord: { label: 'Discord', secretField: 'webhook', build: webhook('discord', (_c, text) => ({ content: text }), 2000) },
  teams: { label: 'Teams', secretField: 'webhook', build: webhook('teams', teamsBody, 28_000) },
  telegram: {
    label: 'Telegram',
    secretField: 'botToken',
    build(secret, ctx, text) {
      if (!BOT_TOKEN.test(secret)) throw new ConnectorRefused('bad_token', 'The bot token looks like 123456:ABC… from @BotFather')
      // The chat ID may be a {{secrets.NAME}} too, so a template need not carry one.
      const chatId = typeof ctx.config.chatId === 'number' ? String(ctx.config.chatId) : resolveField(ctx.config.chatId, [])
      if (!chatId) throw new ConnectorRefused('chat_id_required', 'Chat ID is required')
      return { url: `https://api.telegram.org/bot${secret}/sendMessage`, host: 'api.telegram.org', body: { chat_id: chatId, text: text.slice(0, 4096) } }
    },
  },
}

function connector(key: string): NodeExecutor {
  const app = APPS[key]
  return {
    async execute(ctx) {
      const started = Date.now()
      const secrets: string[] = []
      let host = app.label
      try {
        const text = textOf(ctx.config.text)
        if (!text) throw new ConnectorRefused('text_required', 'Message is required')
        const raw = typeof ctx.config[app.secretField] === 'string' ? (ctx.config[app.secretField] as string).trim() : ''
        if (!raw) throw new ConnectorRefused(`${app.secretField === 'webhook' ? 'webhook' : 'bot_token'}_required`, 'Nothing to send to')
        const secret = resolveField(raw, secrets)
        secrets.push(secret)
        try {
          secrets.push(new URL(secret).pathname)
        } catch {
          /* a token, not a URL */
        }
        const msg = app.build(secret, ctx, text)
        host = msg.host
        const res = await post(msg.url, JSON.stringify(msg.body), {}, ctx.signal)
        const ok = res.status >= 200 && res.status < 300
        const detail = ok ? null : `http_${res.status}${res.body ? `: ${excerpt(res.body, secrets)}` : ''}`
        logSend(app.label, host, res.status, detail, started, secrets)
        return ok ? { kind: 'next', port: 'ok', output: { ok: true, status: res.status } } : { kind: 'next', port: 'error', output: { ok: false, status: res.status, error: detail } }
      } catch (e) {
        const { result, error } = failed(e, secrets)
        logSend(app.label, host, null, error, started, secrets)
        return result
      }
    },
  }
}

export const CONNECTOR_EXECUTORS: Record<string, NodeExecutor> = {
  'slack.message': connector('slack'),
  'discord.message': connector('discord'),
  'teams.message': connector('teams'),
  'telegram.message': connector('telegram'),
}
