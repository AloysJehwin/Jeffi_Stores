import { mediaFieldsOf, NO_REPLY_MEDIA } from '../../reply-media'
import { withRefusal } from '../../send-refusal'
import type { NodeResult } from '../types'
import { buttonLabels, pickButton, senderOf, since, whatsappMedia } from './channels'
import { whatsappTemplate, whatsappText, withSender } from './messages'
import { sendOnce } from './send-once'
import { actorOf, at, attributeMessage, callTool, errText, minutesOf } from './shared'
import { sendWaButtons } from './wa-send'
import type { KeepWaiting, NodeContext, NodeExecutor, ResumeResult } from './types'
import { earlierFailure, failedOutput, isOurFailure, lastSent, MESSAGE_FAILED, seenFailures, seenPart, type FailureScope } from './undelivered'

// The WhatsApp node: one executor over the existing send paths, so consent, opt-out, test numbers, quiet hours, the 24-hour
// window and the per-phone lock apply as they did to the retired whatsapp.* nodes (the engine's gate runs before this).

const WA_MEDIA = ['image', 'document', 'video', 'audio']
// The outreach tools this node sends through: a node type without a hook row is not granted them by the graph scan.
const TOOLS = ['sendWhatsAppTemplate', 'sendWhatsAppText', 'sendSms']

/** The context a delegated executor runs with: the same, with the send tools allowed. */
export const granted = (ctx: NodeContext): NodeContext => ({ ...ctx, allowedTools: [...new Set([...ctx.allowedTools, ...TOOLS])] })

/** The retired executors answer on ok/error; the service nodes answer on out/error. */
export const toOut = (r: NodeResult): NodeResult => (r.kind === 'next' && r.port === 'ok' ? { ...r, port: 'out' } : r)

export const failure = (error: string): NodeResult => ({ kind: 'next', port: 'error', output: { ok: false, error } })

const plain = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

/** Nothing came back: the question could not go out, so the run takes the same item as a timeout (nobody is routed on an answer never asked). */
const unsent = (error: string): NodeResult => ({ kind: 'next', port: 'out', output: { ok: false, sent: false, error, route: 'timeout', reply: '', button: '', timedOut: true, hasMedia: false, ...NO_REPLY_MEDIA } })

// "End if our message does not arrive": the wait also hears message.failed for the message it is about and takes `error`.
const watching = (ctx: NodeContext) => ctx.config.endIfUndelivered === true

const park = (ctx: NodeContext, output?: Record<string, unknown>): NodeResult => ({
  kind: 'wait',
  wait: { event: 'whatsapp.reply', ...(watching(ctx) ? { events: [MESSAGE_FAILED] } : {}), match: {}, timeoutAt: at(ctx.now, minutesOf(ctx.config.timeoutMinutes, 1440)).toISOString() },
  ...(output ? { output } : {}),
})

/** What the park output keeps for the option: which message counts, and the failures already acted on. */
const watch = (ctx: NodeContext, scope: Omit<FailureScope, 'runId'>): Record<string, unknown> =>
  watching(ctx) ? { watch: { ...scope, whatsappOnly: true }, ...seenPart(seenFailures(ctx.run.context.nodes)) } : {}

const undelivered = (d: Record<string, unknown>, seen: readonly string[]): Record<string, unknown> => ({ ok: false, sent: true, ...failedOutput(d, seen), timedOut: false, hasMedia: false, ...NO_REPLY_MEDIA })
const timedOut = (): ResumeResult => ({ port: 'out', output: { route: 'timeout', reply: '', button: '', timedOut: true, hasMedia: false, ...NO_REPLY_MEDIA } })

/** Wait for a reply: with the option on, about the newest message to them, and at once through `error` when it already failed. */
async function awaitReply(ctx: NodeContext): Promise<NodeResult> {
  if (!watching(ctx) || ctx.dry) return park(ctx)
  const id = await lastSent(ctx)
  const seen = seenFailures(ctx.run.context.nodes)
  const early = id ? await earlierFailure(ctx, { runId: ctx.run.id, ids: [id], whatsappOnly: true }, seen) : null
  if (early) return { kind: 'next', port: 'error', output: undelivered(early, seen) }
  return park(ctx, watch(ctx, { ids: id ? [id] : [] }))
}

/** A failed message that is the one this step is about ends the wait through `error`; any other keeps it waiting. */
function ownFailure(ctx: NodeContext, d: Record<string, unknown>): ResumeResult | KeepWaiting {
  const prior = plain(ctx.run.context.nodes[ctx.node.id])
  const scope = plain(prior.watch)
  const seen = seenFailures(ctx.run.context.nodes)
  if (!watching(ctx) || !prior.watch || !isOurFailure(d, { ...(scope as Omit<FailureScope, 'runId'>), runId: ctx.run.id }, seen)) return { keepWaiting: true }
  return { port: 'error', output: undelivered(d, seen) }
}

/** At the timeout, with the option on: a failure of its message that the wait missed (another run heard it first) still takes `error`. */
async function missedFailure(ctx: NodeContext): Promise<ResumeResult> {
  const prior = plain(ctx.run.context.nodes[ctx.node.id])
  const seen = seenFailures(ctx.run.context.nodes)
  const d = prior.watch ? await earlierFailure(ctx, { ...(plain(prior.watch) as Omit<FailureScope, 'runId'>), runId: ctx.run.id }, seen) : null
  return d ? { port: 'error', output: undelivered(d, seen) } : timedOut()
}

async function buttonsOnly(ctx: NodeContext): Promise<NodeResult> {
  const body = String(ctx.config.text ?? '').trim().slice(0, 1024)
  const labels = buttonLabels(ctx.config.buttons)
  if (!body || !labels.length) return failure(body ? 'no_buttons' : 'no_message')
  return sendOnce(ctx, { channel: 'whatsapp', replayed: { kind: 'next', port: 'out', output: { ok: true, replayed: true } } }, async () => {
    try {
      const t0 = since(ctx)
      const r = await sendWaButtons(ctx.contact, body, labels, actorOf(ctx), ctx.now, senderOf(ctx.config.from))
      if (!r.ok) return failure(r.error)
      await attributeMessage(ctx, t0)
      return { kind: 'next', port: 'out', output: { ok: true, sent: r.mode === 'sent', mode: r.mode, via: r.via ?? null, messageId: r.messageId } }
    } catch (e) {
      return failure(errText(e))
    }
  })
}

async function sendMessage(ctx: NodeContext): Promise<NodeResult> {
  const type = String(ctx.config.messageType ?? 'text')
  if (type === 'text') return toOut(await whatsappText.execute(ctx))
  if (WA_MEDIA.includes(type)) return toOut(await whatsappMedia.execute({ ...ctx, config: { ...ctx.config, mediaKind: type } }))
  if (type === 'buttons') return buttonsOnly(ctx)
  return failure('invalid_message_type')
}

/** The template's values: digit keys are its {{n}} body values, `button` is the link button's page, `header` the header media link. */
async function sendTemplateOp(ctx: NodeContext): Promise<NodeResult> {
  const slug = String(ctx.config.template ?? '').trim()
  if (!slug) return failure('no_template')
  const params = plain(ctx.config.params)
  const variables = Object.fromEntries(Object.entries(params).filter(([k]) => k !== 'button' && k !== 'header'))
  return toOut(await whatsappTemplate.execute({ ...ctx, config: { ...ctx.config, template: slug, variables, buttonUrl: params.button, mediaUrl: params.header } }))
}

async function sendAndWait(ctx: NodeContext): Promise<NodeResult> {
  const labels = buttonLabels(ctx.config.buttons)
  const text = String(ctx.config.text ?? '').trim().slice(0, labels.length ? 1024 : 1000)
  if (!text) return failure('no_message')
  return sendOnce(ctx, { channel: 'whatsapp', replayed: park(ctx, { sent: true, replayed: true, buttons: labels }), unconfirmed: unsent('send_unconfirmed') }, async () => {
    try {
      const t0 = since(ctx)
      if (labels.length) {
        const r = await sendWaButtons(ctx.contact, text, labels, actorOf(ctx), ctx.now, senderOf(ctx.config.from))
        if (!r.ok) return unsent(r.error)
        await attributeMessage(ctx, t0)
        const scope = r.messageId ? { ids: [r.messageId] } : { sentAt: [t0.toISOString()], unattributed: true }
        return park(ctx, { sent: true, mode: r.mode, via: r.via ?? null, messageId: r.messageId, buttons: labels, ...watch(ctx, scope) })
      }
      const out = await withRefusal(() => withSender(ctx.config.from, () => callTool(ctx, 'sendWhatsAppText', { text })))
      if (!out.ok) return unsent(out.error ?? 'failed')
      await attributeMessage(ctx, t0)
      // The text tool does not hand back its message id: the run's message written just then is it.
      return park(ctx, { sent: true, mode: out.data?.mode ?? 'sent', buttons: [], ...watch(ctx, { sentAt: [t0.toISOString()], unattributed: true }) })
    } catch (e) {
      return unsent(errText(e))
    }
  })
}

export const whatsapp: NodeExecutor = {
  async execute(c) {
    const ctx = granted(c)
    switch (String(ctx.config.operation ?? 'send_message')) {
      case 'send_message':
        return sendMessage(ctx)
      case 'send_template':
        return sendTemplateOp(ctx)
      case 'send_and_wait':
        return sendAndWait(ctx)
      case 'wait_reply':
        return awaitReply(ctx)
      default:
        return { kind: 'fail', error: 'invalid_operation' }
    }
  },
  resume(ctx, event) {
    if (event === 'timeout') return watching(ctx) && !ctx.dry ? missedFailure(ctx) : timedOut()
    if (event.kind === MESSAGE_FAILED) return ownFailure(ctx, event.data ?? {})
    const d = event.data
    const text = typeof d.text === 'string' ? d.text : ''
    // The files they sent (kept under the contact), a shared place or contact card: a media-only reply is a reply.
    const heard = { text, timedOut: false, hasMedia: !!d.hasMedia, messageId: d.messageId ?? null, ...mediaFieldsOf(d) }
    const prior = ctx.run.context.nodes[ctx.node.id] as { buttons?: unknown; strays?: number } | undefined
    // With buttons only a tap (or its label or number typed) answers; anything else keeps the wait going.
    const labels = ctx.config.operation === 'send_and_wait' ? buttonLabels(prior?.buttons ?? ctx.config.buttons) : []
    if (labels.length) {
      const i = pickButton(labels, d)
      if (i < 0) return { keepWaiting: true, progress: { strays: (prior?.strays ?? 0) + 1, lastText: text.slice(0, 200) } }
      return { port: 'out', output: { ...heard, route: labels[i], reply: labels[i], button: labels[i], index: i } }
    }
    return { port: 'out', output: { ...heard, route: 'reply', reply: text, button: '' } }
  },
}
