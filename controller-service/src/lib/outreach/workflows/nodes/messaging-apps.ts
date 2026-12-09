import type { NodeResult } from '../types'
import { emailSend } from './channels'
import { CONNECTOR_EXECUTORS } from './connectors'
import { smsTemplate } from './messages'
import { granted, toOut } from './whatsapp'
import type { NodeContext, NodeExecutor } from './types'

// SMS, Send Email and the chat apps (Slack, Telegram, Discord, Microsoft Teams): the service nodes over the retired nodes' send code.

/** Dry runs reach a node that is neither a channel nor a hooked sender here, so it answers for itself: nothing goes out. */
const isDry = (ctx: NodeContext): boolean => ctx.dry ?? !!ctx.run?.is_dry
const drySent = (): NodeResult => ({ kind: 'next', port: 'out', output: { ok: true, sent: false, dry: true } })

export const sms: NodeExecutor = {
  async execute(ctx) {
    return toOut(await smsTemplate.execute(granted(ctx)))
  },
}

export const sendEmail: NodeExecutor = {
  async execute(ctx) {
    if (isDry(ctx)) return drySent()
    return toOut(await emailSend.execute(ctx))
  },
}

interface ChatApp {
  /** The retired connector whose send code this node runs. */
  connector: string
  /** Fields that hold a {{secrets.NAME}} and what each falls back to when the node leaves it empty. */
  secrets: Record<string, string>
  /** Fields that may hold a {{secrets.NAME}} but have no default. */
  refs?: string[]
}

const SECRET_REF = /\{\{\s*secrets\./

/**
 * The connector resolves {{secrets.NAME}} itself, so a secret reference must reach it unrendered: the engine renders every field
 * of a node type without the keepSecrets hook, and a secret there would come out empty. Everything else is the rendered config.
 */
function secretsKept(ctx: NodeContext, app: ChatApp): Record<string, unknown> {
  const raw = (ctx.node.config ?? {}) as Record<string, unknown>
  const config: Record<string, unknown> = { ...ctx.config }
  for (const [key, fallback] of Object.entries(app.secrets)) {
    const v = raw[key]
    if (typeof v === 'string' && SECRET_REF.test(v)) config[key] = v
    else if (v === undefined || v === '') config[key] = fallback
  }
  for (const key of app.refs ?? []) if (typeof raw[key] === 'string' && SECRET_REF.test(raw[key] as string)) config[key] = raw[key]
  return config
}

function chat(app: ChatApp): NodeExecutor {
  return {
    async execute(ctx) {
      if (isDry(ctx)) return drySent()
      return toOut(await CONNECTOR_EXECUTORS[app.connector].execute({ ...ctx, config: secretsKept(ctx, app) }))
    },
  }
}

export const slack = chat({ connector: 'slack.message', secrets: { webhook: '{{secrets.SLACK_WEBHOOK_URL}}' } })
export const discord = chat({ connector: 'discord.message', secrets: { webhook: '{{secrets.DISCORD_WEBHOOK_URL}}' } })
export const msTeams = chat({ connector: 'teams.message', secrets: { webhook: '{{secrets.TEAMS_WEBHOOK_URL}}' } })
export const telegram = chat({ connector: 'telegram.message', secrets: { botToken: '{{secrets.TELEGRAM_BOT_TOKEN}}' }, refs: ['chatId'] })
