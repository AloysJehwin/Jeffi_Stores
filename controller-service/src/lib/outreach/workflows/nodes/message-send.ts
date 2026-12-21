import { resolveRecipientLocale } from '@jeffi/i18n'
import { getTranslator } from '@jeffi/i18n/load'
import { settingsProgram } from '../../agent/runtime'
import { normalizePhone } from '../../phone'
import { getProgramState } from '../../program-state'
import { mayReach } from '../../reach'
import { recipientRefusal, upsertRecipient } from '../recipient'
import { nodeTestRecipient } from '../test-numbers'
import type { NodeResult } from '../types'
import { takeoverHold } from './apps-shared'
import { sendTemplate } from './library-send'
import { sendOnce } from './send-once'
import { attributeMessage, callTool, errText } from './shared'
import type { NodeContext, NodeExecutor } from './types'

// message.send: the channels in `order`, first one that goes out wins. Each channel goes through the same tool or mail
// sender as its single-channel node, so consent, the 24-hour window, quotas and the audit row are theirs.

export type Channel = 'whatsapp' | 'sms' | 'email'
export interface Tried {
  channel: Channel
  error: string
}

const ORDER = /^(whatsapp|sms|email)(,(whatsapp|sms|email))*$/
const EMAIL = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max)

/** The channels to try, in order and without repeats; null for a value that is not an order. */
export function parseOrder(v: unknown): Channel[] | null {
  const s = String(v ?? 'whatsapp,sms,email').trim().toLowerCase()
  if (!ORDER.test(s)) return null
  return [...new Set(s.split(','))] as Channel[]
}

/** The recipient email as sent: trimmed and lower-cased; '' when empty, null when not an address. */
export function emailOf(v: unknown): string | null {
  const e = String(v ?? '').trim().toLowerCase()
  return !e ? '' : EMAIL.test(e) ? e : null
}

/** What each channel has to send, or why it is skipped. Pure: the dry run reads it too. */
export function channelPlan(config: Record<string, unknown>, runPhone: string | null | undefined): { channel: Channel; skip?: string; to?: string | null }[] | null {
  const order = parseOrder(config.order)
  if (!order) return null
  const given = text(config.to, 40)
  const phone = given ? normalizePhone(given) : normalizePhone(runPhone)
  const email = emailOf(config.email)
  return order.map(channel => {
    if (channel === 'email') return email === '' ? { channel, skip: 'no_email' } : email === null ? { channel, skip: 'invalid_email' } : { channel, to: email }
    if (!phone) return { channel, skip: given ? 'invalid_phone' : 'no_phone' }
    if (channel === 'sms' && !text(config.smsTemplate, 100)) return { channel, skip: 'no_sms_template' }
    if (channel === 'whatsapp' && !text(config.waTemplate, 100) && !text(config.text, 4000)) return { channel, skip: 'no_text' }
    return { channel, to: phone }
  })
}

const sender = (from: unknown) => (from === 'platform' ? ('ecom' as const) : from === 'store' ? ('customer' as const) : undefined)
const withSender = async <T>(from: unknown, fn: () => Promise<T>): Promise<T> => {
  const s = sender(from)
  return s ? (await import('../../whatsapp')).withWaSender(s, fn) : fn()
}
const idOf = (data: unknown): string | null => {
  const id = (data as { messageId?: unknown } | null | undefined)?.messageId
  return typeof id === 'string' && id ? id : null
}

async function sendWhatsApp(ctx: NodeContext): Promise<{ id: string | null } | string> {
  const t0 = new Date(ctx.now.getTime() - 1000)
  const template = text(ctx.config.waTemplate, 100)
  const out = await withSender(ctx.config.from, () =>
    template ? sendTemplate(ctx, 'whatsapp', template, ctx.config.variables) : callTool(ctx, 'sendWhatsAppText', { text: text(ctx.config.text, 4000) })
  )
  if (!out.ok) return out.error ?? 'failed'
  await attributeMessage(ctx, t0)
  return { id: idOf(out.data) }
}

async function sendSms(ctx: NodeContext): Promise<{ id: string | null } | string> {
  const out = await sendTemplate(ctx, 'sms', text(ctx.config.smsTemplate, 100), ctx.config.variables)
  return out.ok ? { id: idOf(out.data) } : (out.error ?? 'failed')
}

async function sendEmail(ctx: NodeContext, to: string): Promise<{ id: string | null } | string> {
  if (process.env.MAIL_DISABLED === 'true') return 'mail_disabled'
  const body = text(ctx.config.text, 5000)
  const { sendAuditedMail } = await import('@/lib/shared/mail-audit')
  // The author's words go out as written; only the subject we supply follows the contact's language.
  const written = text(ctx.config.subject, 200)
  const locale = written ? null : resolveRecipientLocale({ preferred: ctx.contact.language })
  const r = await sendAuditedMail({
    to,
    subject: locale ? (await getTranslator(locale, 'email.platform.outreach'))('defaultSubject') : written,
    text: body,
    html: `<p>${esc(body).replace(/\n/g, '<br>')}</p>`,
    kind: 'outreach_workflow',
    entityType: ctx.contact.id ? 'outreach_contact' : 'workflow_run',
    entityId: ctx.contact.id || ctx.run.id,
    metadata: { workflowId: ctx.workflow.id, runId: ctx.run.id },
    ...(locale && { locale }),
  })
  return r.messageId ? { id: r.messageId } : 'not_sent'
}

const fail = (error: string, tried: Tried[] = []): NodeResult => ({ kind: 'next', port: 'error', output: { ok: false, error, tried } })

// A replayed step takes the ok exit only when a WhatsApp message left since the first attempt; see send-once.ts.
const REPLAYED: NodeResult = { kind: 'next', port: 'ok', output: { ok: true, replayed: true, tried: [] } }

export const messageSend: NodeExecutor = {
  async execute(ctx) {
    const order = parseOrder(ctx.config.order)
    if (!order) return { kind: 'fail', error: 'invalid_order' }
    const text0 = text(ctx.config.text, 5000)
    if (!text0) return { kind: 'fail', error: 'empty_message' }

    // A phone other than the run's: the contact row for it (a live test reaches only the test numbers), as the engine does for a channel node.
    const given = normalizePhone(text(ctx.config.to, 40))
    let c = ctx
    let testNumber = !!ctx.testRecipient
    if (given && given !== ctx.contact.phone) {
      testNumber = await nodeTestRecipient(ctx, given)
      if (ctx.run.is_test && !ctx.run.is_dry && !testNumber) return { kind: 'fail', error: `not_test_number: ${given} is not a test number (the workflow's Settings › Test numbers); run it dry or add it there` }
      c = { ...ctx, contact: await upsertRecipient(given, { overwrite: !!ctx.run.is_test && !ctx.run.is_dry }), testRecipient: testNumber }
    }
    const plan = channelPlan(c.config, c.contact.phone)!
    const contact = c.contact

    // Consent first: nothing goes out to someone who opted out, on any channel (mail included, as email.send). A test number is never blocked.
    if (!testNumber && (contact.opted_out_at || contact.status === 'opted_out' || contact.status === 'suppressed')) return { kind: 'end', outcome: 'opted_out' }
    const tried: Tried[] = []
    const reachable = plan.filter(p => !p.skip)
    const phoneChannels = reachable.filter(p => p.channel !== 'email')
    let blockPhone: string | null = null
    if (phoneChannels.length && contact.phone && !testNumber) {
      if (await recipientRefusal(contact.phone)) return { kind: 'end', outcome: 'opted_out' }
      const held = await takeoverHold(contact, c.now)
      if (held) return held
      if (contact.handoff_at) return { kind: 'end', outcome: 'handed_off' }
      const state = await getProgramState(settingsProgram(contact)).catch(() => null)
      if (!mayReach(state, contact.phone)) {
        // Mail is not gated by the outreach switch; with nothing else to try, wait like the channel nodes do.
        if (!reachable.some(p => p.channel === 'email')) return { kind: 'delay', until: new Date(c.now.getTime() + 30 * 60_000).toISOString(), blocked: true, reason: 'program_disabled' }
        blockPhone = 'program_disabled'
      }
    }

    return sendOnce(c, { channel: order.includes('whatsapp') ? 'whatsapp' : 'other', replayed: REPLAYED }, async () => {
      for (const p of plan) {
        if (p.skip) {
          tried.push({ channel: p.channel, error: p.skip })
          continue
        }
        if (p.channel !== 'email' && blockPhone) {
          tried.push({ channel: p.channel, error: blockPhone })
          continue
        }
        try {
          const r = p.channel === 'whatsapp' ? await sendWhatsApp(c) : p.channel === 'sms' ? await sendSms(c) : await sendEmail(c, p.to!)
          if (typeof r === 'string') tried.push({ channel: p.channel, error: r })
          else return { kind: 'next', port: 'ok', output: { ok: true, channel: p.channel, messageId: r.id, tried } }
        } catch (e) {
          tried.push({ channel: p.channel, error: errText(e) })
        }
      }
      return fail('all_channels_failed', tried)
    })
  },
}
