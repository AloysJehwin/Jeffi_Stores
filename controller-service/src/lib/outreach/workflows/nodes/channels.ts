import { sendOnce } from './send-once'
import { actorOf, at, attributeMessage, errText, minutesOf, stopNote } from './shared'
import { sendWaButtons, sendWaMedia } from './wa-send'
import type { NodeResult } from '../types'
import { stepKey, type NodeContext, type NodeExecutor } from './types'

// The new message and staff nodes. Channel ones (media, buttons) run under the engine's phone lock and outreach gate.

const fail = (error: string) => ({ kind: 'next' as const, port: 'error', output: { ok: false, error } })
// The node's "Send from": platform is the ecom number, store the customer number, auto leaves the default rule.
export const senderOf = (from: unknown) => (from === 'platform' ? ('ecom' as const) : from === 'store' ? ('customer' as const) : undefined)
const HTTPS = /^https:\/\/[^\s]+$/i
const EMAIL = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
export const since = (ctx: NodeContext) => new Date(ctx.now.getTime() - 1000)
// A replayed step (crash after the send, before the step was saved) must not send again; see send-once.ts.
const REPLAYED = { kind: 'next' as const, port: 'ok', output: { ok: true, replayed: true } }

export const whatsappMedia: NodeExecutor = {
  async execute(ctx) {
    const url = String(ctx.config.url ?? '').trim()
    if (!HTTPS.test(url)) return fail('invalid_url')
    const kind = (['document', 'video', 'audio'] as const).find(k => k === ctx.config.mediaKind) ?? 'image'
    // An audio message has no caption.
    const caption = kind === 'audio' ? '' : String(ctx.config.caption ?? '').trim().slice(0, 1000)
    const filename = String(ctx.config.filename ?? '').trim().slice(0, 100)
    return sendOnce(ctx, { channel: 'whatsapp', replayed: REPLAYED }, async () => {
    try {
      const t0 = since(ctx)
      const r = await sendWaMedia(ctx.contact, { kind, url, caption, filename }, actorOf(ctx), ctx.now, senderOf(ctx.config.from))
      if (!r.ok) return fail(r.error)
      await attributeMessage(ctx, t0)
      return { kind: 'next', port: 'ok', output: { ok: true, sent: r.mode === 'sent', mode: r.mode, messageId: r.messageId } }
    } catch (e) {
      return fail(errText(e))
    }
    })
  },
}

/** The button labels as sent: one to three, 20 characters, distinct ignoring case. */
export function buttonLabels(v: unknown): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const x of Array.isArray(v) ? v : []) {
    const t = typeof x === 'string' ? x.trim().slice(0, 20) : ''
    if (t && !seen.has(t.toLowerCase())) {
      seen.add(t.toLowerCase())
      out.push(t)
    }
  }
  return out.slice(0, 3)
}

/** Which button an answer picks: the tapped button's id (b1..b3), else the label typed, else its number. -1 for none. */
export function pickButton(labels: string[], d: { buttonId?: unknown; text?: unknown }): number {
  const id = /^b([1-3])$/.exec(String(d.buttonId ?? ''))
  if (id && Number(id[1]) <= labels.length) return Number(id[1]) - 1
  const text = String(d.text ?? '').trim().toLowerCase()
  const byLabel = labels.findIndex(l => l.toLowerCase() === text)
  if (byLabel >= 0) return byLabel
  const n = /^([1-3])[.)]?$/.exec(text)
  return n && Number(n[1]) <= labels.length ? Number(n[1]) - 1 : -1
}

export const whatsappButtons: NodeExecutor = {
  async execute(ctx) {
    const body = String(ctx.config.body ?? '').trim().slice(0, 1024)
    const labels = buttonLabels(ctx.config.buttons)
    if (!body || !labels.length) return { kind: 'fail', error: body ? 'no_buttons' : 'no_question' }
    const waitFor = (output: Record<string, unknown>): NodeResult => ({ kind: 'wait', wait: { event: 'whatsapp.reply', match: {}, timeoutAt: at(ctx.now, minutesOf(ctx.config.timeoutMinutes, 1440)).toISOString() }, output })
    return sendOnce(
      ctx,
      { channel: 'whatsapp', replayed: waitFor({ sent: true, replayed: true, buttons: labels }), unconfirmed: { kind: 'next', port: 'timeout', output: { sent: false, error: 'send_unconfirmed' } } },
      async () => {
    try {
      const t0 = since(ctx)
      const r = await sendWaButtons(ctx.contact, body, labels, actorOf(ctx), ctx.now, senderOf(ctx.config.from))
      // Not sent (window closed, no consent...): the timeout exit, so nobody is routed on an answer they never gave.
      if (!r.ok) return { kind: 'next', port: 'timeout', output: { sent: false, error: r.error } }
      await attributeMessage(ctx, t0)
      return waitFor({ sent: true, mode: r.mode, via: r.via ?? null, messageId: r.messageId, buttons: labels })
    } catch (e) {
      return { kind: 'next', port: 'timeout', output: { sent: false, error: errText(e) } }
    }
      }
    )
  },
  resume(ctx, event) {
    if (event === 'timeout') return { port: 'timeout', output: { timedOut: true } }
    const prior = ctx.run.context.nodes[ctx.node.id] as { buttons?: unknown; strays?: number } | undefined
    const labels = buttonLabels(prior?.buttons ?? ctx.config.buttons)
    const i = pickButton(labels, event.data)
    if (i < 0) return { keepWaiting: true, progress: { strays: (prior?.strays ?? 0) + 1, lastText: String(event.data.text ?? '').slice(0, 200) } }
    return { port: labels[i], output: { button: labels[i], index: i, text: String(event.data.text ?? ''), messageId: event.data.messageId ?? null } }
  },
}

export const emailSend: NodeExecutor = {
  async execute(ctx) {
    const to = String(ctx.config.to ?? '').trim()
    const subject = String(ctx.config.subject ?? '').trim().slice(0, 200)
    const body = String(ctx.config.body ?? '').trim().slice(0, 5000)
    // Not a channel node (no phone), so the engine's gate does not cover it: an opted-out or suppressed recipient (when the run has one) gets no mail either.
    if (ctx.contact.opted_out_at || ctx.contact.status === 'opted_out' || ctx.contact.status === 'suppressed') return fail('opted_out')
    if (!EMAIL.test(to)) return fail('invalid_email')
    if (!subject || !body) return fail('empty_message')
    if (process.env.MAIL_DISABLED === 'true') return { kind: 'next', port: 'ok', output: { ok: true, sent: false, skipped: 'mail_disabled' } }
    return sendOnce(ctx, { channel: 'other', replayed: REPLAYED }, async () => {
    try {
      const { sendAuditedMail } = await import('@/lib/shared/mail-audit')
      const r = await sendAuditedMail({
        to,
        subject,
        text: body,
        html: `<p>${esc(body).replace(/\n/g, '<br>')}</p>`,
        kind: 'outreach_workflow',
        entityType: ctx.contact.id ? 'outreach_contact' : 'workflow_run',
        entityId: ctx.contact.id || ctx.run.id,
        metadata: { workflowId: ctx.workflow.id, runId: ctx.run.id },
      })
      return { kind: 'next', port: 'ok', output: { ok: true, sent: !!r.messageId, messageId: r.messageId ?? null } }
    } catch (e) {
      return fail(errText(e))
    }
    })
  },
}

export const notifyStaff: NodeExecutor = {
  async execute(ctx) {
    const title = String(ctx.config.title ?? '').trim().slice(0, 200)
    if (!title) return fail('no_title')
    const sev = String(ctx.config.severity)
    try {
      const { createAdminNotification } = await import('@/lib/shared/admin-notify')
      await createAdminNotification({
        type: 'workflow_notice',
        category: 'support',
        title,
        message: `${stopNote(ctx)}${String(ctx.config.message ?? '').trim()}`.trim().slice(0, 1000) || null,
        link: `/workflows/runs/${ctx.run.id}`,
        entityType: 'workflow_run',
        entityId: `${ctx.run.id}:${ctx.node.id}:${stepKey(ctx)}`.slice(0, 64),
        severity: sev === 'warning' || sev === 'critical' ? sev : 'info',
      })
      return { kind: 'next', port: 'ok', output: { ok: true } }
    } catch (e) {
      return fail(errText(e))
    }
  },
}

