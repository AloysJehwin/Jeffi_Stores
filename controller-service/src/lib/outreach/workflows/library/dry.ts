import { attachedAgent } from '../attach'
import { askKind, askOptions } from '../ask-keys'
import { buttonLabels } from '../nodes/channels'
import { safeTarget, secretNames } from '../nodes/connector-hosts'
import { channelPlan } from '../nodes/message-send'
import { callContext } from '../nodes/shared'
import type { NodeContext } from '../nodes/types'
import { AI_VOICE_DRY } from '../nodes/ai-voice-dry'
import { renderTemplate } from '../template'
import type { DryFn } from './contract'

// What each sending node would do, from its rendered config. Pure; dry-run.ts calls these before an executor runs.

export const maskedPhone = (p: string | null | undefined): string | null => (p ? `${'•'.repeat(Math.max(0, p.length - 4))}${p.slice(-4)}` : null)
const str = (v: unknown, max = 2000) => String(v ?? '').slice(0, max)
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
/** The number the node reaches: its rendered `to`, else the run's recipient. */
const toOf = (ctx: NodeContext) => maskedPhone(ctx.contact.phone || str(ctx.config.to, 40) || null)

const wa = (kind: string, extra: (ctx: NodeContext) => Record<string, unknown> = () => ({})): DryFn => ctx => ({ channel: 'whatsapp', kind, to: toOf(ctx), ...extra(ctx) })
const templated = (channel: string): DryFn => ctx => ({ channel, kind: 'template', to: toOf(ctx), template: ctx.config.template ?? null, variables: obj(ctx.config.variables) })
const agentSend: DryFn = ctx => ({ channel: 'agent', to: toOf(ctx), agent: ctx.config.skillId ?? ctx.config.agents ?? null, instruction: str(ctx.config.instruction), inputs: obj(ctx.config.inputs) })

/** A secret by its name, never its value; anything typed straight into the node is only said to be there. */
const secretRef = (v: unknown): string => (secretNames(v).length ? secretNames(v).map(n => `{{secrets.${n}}}`).join(' ') : str(v, 1) ? '(typed into the node)' : '')
/** A chat webhook post: where (the secret's name, or the host of a pasted URL, never its path) and what. */
const chat = (channel: string, extra: DryFn = () => ({})): DryFn => ctx => ({ channel, webhook: safeTarget(ctx.config.webhook), ...extra(ctx), text: str(ctx.config.text, 4000) })

const google = (kind: string, extra: DryFn = () => ({})): DryFn => ctx => ({ channel: 'google', kind, connection: str(ctx.config.connectionId, 40), ...extra(ctx) })

export const DRY: Record<string, DryFn> = {
  'whatsapp.template': templated('whatsapp'),
  'sms.template': templated('sms'),
  'whatsapp.text': wa('text', ctx => ({ text: str(ctx.config.text, 4000) })),
  'link.send': wa('link', ctx => ({ link: ctx.config.link ?? 'preview' })),
  'whatsapp.media': wa('', ctx => ({ kind: ctx.config.mediaKind === 'document' ? 'document' : 'image', url: str(ctx.config.url), caption: str(ctx.config.caption, 1000), filename: str(ctx.config.filename, 100) })),
  'whatsapp.buttons': wa('buttons', ctx => ({ body: str(ctx.config.body, 1024), buttons: buttonLabels(ctx.config.buttons) })),
  'email.send': ctx => ({ channel: 'email', to: str(ctx.config.to, 200), subject: str(ctx.config.subject, 200), body: str(ctx.config.body, 5000) }),
  'message.send': ctx => {
    const plan = channelPlan(ctx.config, ctx.contact.phone)
    if (!plan) return { channel: 'auto', order: str(ctx.config.order, 60), error: 'invalid_order' }
    const text = str(ctx.config.text, 4000)
    const channels = plan.map(p => {
      if (p.skip) return { channel: p.channel, skipped: p.skip }
      if (p.channel === 'email') return { channel: 'email', to: p.to, subject: str(ctx.config.subject, 200), body: text }
      if (p.channel === 'sms') return { channel: 'sms', to: maskedPhone(p.to), template: ctx.config.smsTemplate, variables: obj(ctx.config.variables) }
      return ctx.config.waTemplate ? { channel: 'whatsapp', to: maskedPhone(p.to), kind: 'template', template: ctx.config.waTemplate, variables: obj(ctx.config.variables) } : { channel: 'whatsapp', to: maskedPhone(p.to), kind: 'text', text }
    })
    return { channel: 'auto', order: plan.map(p => p.channel), channels, note: 'Stops at the first channel that goes out.' }
  },
  'ai.respond': wa('ai_text', ctx => ({ instruction: str(ctx.config.instruction), agent: ctx.config.skillId ?? null, note: 'The AI writes the text when it really runs.' })),
  'ai.agent': agentSend,
  'agent.team': agentSend,
  'call.place': ctx => {
    // The attached AI Agent's fields win over the call's own, as on a live call (nodes/voice.ts bindCall).
    const node = ctx.graph ? attachedAgent(ctx.graph, ctx.node.id) : null
    const a = node ? renderTemplate(obj(node.config), ctx.scope) : {}
    const facts = obj(a.context)
    return {
      channel: 'voice',
      to: maskedPhone(ctx.contact.phone || String(ctx.config.to ?? '')),
      agent: str(a.skillId, 200) || ctx.config.skillId,
      context: callContext(Object.keys(facts).length ? { ...ctx, config: { ...ctx.config, context: facts } } : ctx).facts,
      instruction: str(a.instruction, 1000) || ctx.config.instruction || undefined,
      language: str(a.language, 10) || ctx.config.language || undefined,
    }
  },
  'showcase.publish': wa('publish_site', () => ({ note: 'Takes the Showcase site live and sends the live and claim links.' })),
  'store.payment_link': wa('payment_link'),
  'store.review_request': wa('review_request'),
  'store.product_link': wa('product_link'),
  'store.checkout_link': ctx => ({ channel: 'sms', kind: 'checkout_link', to: toOf(ctx) }),
  'slack.message': chat('slack'),
  'discord.message': chat('discord'),
  'teams.message': chat('teams', ctx => ({ title: str(ctx.config.title, 200) })),
  'telegram.message': ctx => ({ channel: 'telegram', bot: secretRef(ctx.config.botToken), chatId: str(ctx.config.chatId, 100), text: str(ctx.config.text, 4096) }),
  'gmail.send': google('gmail_send', ctx => ({ to: str(ctx.config.to, 300), cc: str(ctx.config.cc, 300), bcc: str(ctx.config.bcc, 300), subject: str(ctx.config.subject, 300), body: str(ctx.config.body, 5000), attachments: str(ctx.config.attachments, 1).length ? 'yes' : 'none' })),
  'gmail.reply': google('gmail_reply', ctx => ({ messageId: str(ctx.config.messageId, 100), replyAll: ctx.config.replyAll === true, body: str(ctx.config.body, 5000) })),
  'gmail.label': google('gmail_label', ctx => ({ messageId: str(ctx.config.messageId, 100), add: ctx.config.add ?? [], remove: ctx.config.remove ?? [] })),
  'gmail.mark_read': google('gmail_mark', ctx => ({ messageId: str(ctx.config.messageId, 100), state: ctx.config.state === 'unread' ? 'unread' : 'read' })),
  'calendar.create': google('calendar_create', ctx => ({ calendar: str(ctx.config.calendarId, 200) || 'primary', title: str(ctx.config.title, 300), start: str(ctx.config.start, 40), end: str(ctx.config.end, 40), durationMinutes: ctx.config.durationMinutes ?? null, timezone: str(ctx.config.timezone, 60), attendees: str(ctx.config.attendees, 500), meet: ctx.config.meet === true })),
  'calendar.update': google('calendar_update', ctx => ({ calendar: str(ctx.config.calendarId, 200) || 'primary', eventId: str(ctx.config.eventId, 200), title: str(ctx.config.title, 300), start: str(ctx.config.start, 40), end: str(ctx.config.end, 40) })),
  'calendar.cancel': google('calendar_cancel', ctx => ({ calendar: str(ctx.config.calendarId, 200) || 'primary', eventId: str(ctx.config.eventId, 200) })),
  'sheets.append': ctx => ({ channel: 'sheets', credentials: secretRef(ctx.config.credentials), spreadsheetId: str(ctx.config.spreadsheetId, 100), sheet: str(ctx.config.sheet, 100) || 'Sheet1', row: Object.values(obj(ctx.config.values)).map(v => str(v, 200)) }),
  // The n8n-style service nodes: what each operation would send.
  whatsapp: ctx => {
    const op = String(ctx.config.operation ?? 'send_message')
    if (op === 'wait_reply') return wa('wait_reply', () => ({ minutes: ctx.config.timeoutMinutes ?? null }))(ctx)
    if (op === 'send_template') {
      const params = obj(ctx.config.params)
      return { channel: 'whatsapp', kind: 'template', to: toOf(ctx), template: ctx.config.template ?? null, variables: Object.fromEntries(Object.entries(params).filter(([k]) => k !== 'button' && k !== 'header')), button: params.button ?? null }
    }
    if (op === 'send_and_wait') return wa('buttons', () => ({ body: str(ctx.config.text, 1024), buttons: buttonLabels(ctx.config.buttons) }))(ctx)
    const type = String(ctx.config.messageType ?? 'text')
    if (type === 'buttons') return wa('buttons', () => ({ body: str(ctx.config.text, 1024), buttons: buttonLabels(ctx.config.buttons) }))(ctx)
    if (type === 'text') return wa('text', () => ({ text: str(ctx.config.text, 4000) }))(ctx)
    return wa(type, () => ({ url: str(ctx.config.url), caption: str(ctx.config.caption, 1000), filename: str(ctx.config.filename, 100) }))(ctx)
  },
  'whatsapp.ask': ctx => {
    const kind = askKind(ctx.config.answerType)
    const options = askOptions(kind, ctx.config.options)
    const template = str(ctx.config.template, 100) || null
    return {
      channel: 'whatsapp',
      kind: 'ask',
      to: toOf(ctx),
      question: str(ctx.config.question, 1024),
      answer: kind,
      ...(options.length ? { buttons: options } : {}),
      template,
      templateAsks: ctx.config.templateAsks === true && !!template,
      minutes: ctx.config.timeoutMinutes ?? null,
      remindAfter: ctx.config.remindAfterMinutes || null,
    }
  },
  sms: templated('sms'),
  send_email: ctx => ({ channel: 'email', to: str(ctx.config.to, 200), subject: str(ctx.config.subject, 200), body: str(ctx.config.body, 5000) }),
  slack: chat('slack'),
  discord: chat('discord'),
  ms_teams: chat('teams', ctx => ({ title: str(ctx.config.title, 200) })),
  telegram: ctx => ({ channel: 'telegram', bot: secretRef(ctx.config.botToken), chatId: str(ctx.config.chatId, 100), text: str(ctx.config.text, 4096) }),
  ...AI_VOICE_DRY,
}
