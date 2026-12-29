import { createHash } from 'node:crypto'
import { outreachPool } from '../../db'
import { recordEvent } from '../../events'
import { withRefusal } from '../../send-refusal'
import { askKind, askOf, askOptionId, askOptions, plainAnswer, type AskKind } from '../ask-keys'
import { isMainEdge, type NodeResult, type WaitSpec, type WorkflowEvent } from '../types'
import { senderOf, since } from './channels'
import { sendTemplate } from './library-send'
import { withSender } from './messages'
import { sendOnce } from './send-once'
import { actorOf, at, attributeMessage, callTool, errText, minutesOf } from './shared'
import { stepKey, type KeepWaiting, type NodeContext, type NodeExecutor, type ResumeResult, type ReWait } from './types'
import { earlierFailure, failedOutput, isOurFailure, MESSAGE_FAILED, seenFailures, seenPart, type FailureScope } from './undelivered'
import { sendWaChoice, type Choice } from './wa-send'
import { granted } from './whatsapp'

// "Ask on WhatsApp and wait": one question (a free answer, reply buttons or a list) and a wait with its own exits. Outside the
// 24-hour window only an approved template may open the chat; without one the step takes "failed" and says why. A tap carries
// the question's key and a typed option is compared plainly, so with several questions waiting the answer reaches its own
// (engine/events.ts claimOf). The answer is the step's output and is kept on the contact (extra.answers.<saveAs>). When the
// question (or the template before it) does not arrive, the step takes "failed" with the reason (undelivered.ts).

export const ASK_PORTS = ['answered', 'no_answer', 'stopped', 'failed'] as const

// Refusals that mean the person (or our team, taking the chat over) stopped the conversation, not a fault.
const STOPS = new Set(['opted_out', 'suppressed', 'taken_over'])

/** What the step keeps on the run while it waits; its resume reads it there. */
export interface Asked {
  key: string
  kind: AskKind
  options: string[]
  question: string
  askedAt: string
  minutes: number
  remindMinutes: number
  deadline: string
  remindAt: string | null
  reminded: boolean
  /** template: the chat was closed (or the template asks the question), so the approved template went. */
  via: 'question' | 'template'
  /** False while only the opening template has gone: their first reply opens the chat and the question follows. */
  questionSent: boolean
  saveAs: string
  /** The question's own messages (the template, the question; not the reminder): their failure ends the wait. */
  sentIds?: string[]
  /** When such a message went whose id is not known (a text). */
  sentTimes?: string[]
}

type Sent = { ok: true; mode: string; messageId: string | null } | { ok: false; error: string }

const plain = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
/** The same for every replay of this execution, so the ids on buttons already sent stay valid. */
export const askKey = (ctx: Pick<NodeContext, 'run' | 'node' | 'item'>): string => createHash('sha256').update(`${ctx.run.id}:${ctx.node.id}:${stepKey(ctx)}`).digest('hex').slice(0, 12)

const keyName = (v: unknown) =>
  String(v ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40)

/** Which option a reply picks (0-based): this question's own tapped id, else the label or its number typed; -1 for none. */
export function pickOption(a: Pick<Asked, 'key' | 'options'>, d: { buttonId?: unknown; text?: unknown }): number {
  const tap = askOf(d.buttonId)
  if (tap && tap.key === a.key && tap.n <= a.options.length) return tap.n - 1
  const t = plainAnswer(d.text)
  if (!t) return -1
  const i = a.options.findIndex(o => plainAnswer(o) === t)
  if (i >= 0) return i
  const n = /^(10|[1-9])$/.exec(t)
  return n && Number(n[1]) <= a.options.length ? Number(n[1]) - 1 : -1
}

/** A tap of this question first, then a typed option of it; any other reply goes to the newest question. */
export const preferOf = (a: Pick<Asked, 'key' | 'options'>): Record<string, unknown>[] =>
  a.options.length ? [{ ask: a.key }, { answer: [...a.options.map(plainAnswer), ...a.options.map((_, i) => String(i + 1))] }] : []

const waitOf = (a: Asked): Omit<WaitSpec, 'nodeId'> => ({
  event: 'whatsapp.reply',
  events: ['contact.stopped', MESSAGE_FAILED],
  match: {},
  timeoutAt: a.remindAt && !a.reminded ? a.remindAt : a.deadline,
  ...(a.options.length ? { prefer: preferOf(a) } : {}),
})

const summary = (a: Asked) => ({ question: a.question, options: a.options, saveAs: a.saveAs, askedAt: a.askedAt, via: a.via, reminded: a.reminded })
const failed = (error: string, a?: Asked): NodeResult => ({ kind: 'next', port: 'failed', output: { ...(a ? summary(a) : {}), ok: false, sent: false, answer: '', option: '', error } })
const stopped = (reason: string, a: Asked): ResumeResult => ({ port: 'stopped', output: { ...summary(a), answer: '', option: '', reason } })
const again = (a: Asked, extra: Record<string, unknown> = {}): ReWait => ({ kind: 'wait', wait: waitOf(a), output: { ...a, sent: true, ...extra } })

/** The question's message, kept so a failure report can be matched to it: by its id, else by when it went. */
const tracked = (a: Asked, r: Sent, t0: Date): Pick<Asked, 'sentIds' | 'sentTimes'> => {
  const ids = a.sentIds ?? []
  const times = a.sentTimes ?? []
  if (!r.ok || r.mode === 'replayed') return { sentIds: ids, sentTimes: times }
  return r.messageId ? { sentIds: [...ids, r.messageId], sentTimes: times } : { sentIds: ids, sentTimes: [...times, t0.toISOString()] }
}

const askScope = (ctx: NodeContext, a: Asked): FailureScope => ({ runId: ctx.run.id, ids: a.sentIds ?? [], sentAt: a.sentTimes ?? [], unattributed: true, whatsappOnly: true })
const ownFailed = (a: Asked, d: Record<string, unknown>, seen: readonly string[]): ResumeResult => ({ port: 'failed', output: { ...summary(a), ok: false, sent: true, answer: '', option: '', ...failedOutput(d, seen) } })

// Only where "failed" leads somewhere: a workflow published before that branch existed waits on to "no answer", as it did.
const routed = (ctx: NodeContext): boolean => !!ctx.graph?.edges?.some(e => isMainEdge(e) && e.from === ctx.node.id && e.fromPort === 'failed')

/** A failed message that is the question's own ends the wait through "failed", with the reason in words. */
function failedMessage(ctx: NodeContext, a: Asked, d: Record<string, unknown>): ResumeResult | KeepWaiting {
  const seen = seenFailures(ctx.run.context.nodes)
  return routed(ctx) && isOurFailure(d, askScope(ctx, a), seen) ? ownFailed(a, d, seen) : { keepWaiting: true }
}

/** At a timeout: a failure of the question's own that the wait missed (it came before the wait was stored and another run heard it). */
async function missedFailure(ctx: NodeContext, a: Asked): Promise<ResumeResult | null> {
  if (ctx.dry || !routed(ctx) || !(a.sentIds?.length || a.sentTimes?.length)) return null
  const seen = seenFailures(ctx.run.context.nodes)
  const d = await earlierFailure(ctx, askScope(ctx, a), seen)
  return d ? ownFailed(a, d, seen) : null
}

function askedOf(v: unknown): Asked | null {
  const a = plain(v)
  return typeof a.key === 'string' && Array.isArray(a.options) && typeof a.deadline === 'string' ? (a as unknown as Asked) : null
}

const stopOf = (c: NodeContext['contact']): string | null => (c.opted_out_at || c.status === 'opted_out' ? 'opted_out' : c.status === 'suppressed' ? 'suppressed' : null)

async function putQuestion(ctx: NodeContext, a: Asked): Promise<Sent> {
  try {
    if (a.options.length) {
      const button = String(ctx.config.listButton ?? '').trim().slice(0, 20) || 'Choose'
      const ch: Choice = a.kind === 'list' ? { kind: 'list', labels: a.options, button } : { kind: 'buttons', labels: a.options }
      const r = await sendWaChoice(ctx.contact, a.question, ch, i => askOptionId(a.key, i + 1), actorOf(ctx), ctx.now, senderOf(ctx.config.from))
      return r.ok ? { ok: true, mode: r.mode, messageId: r.messageId } : r
    }
    return await sendText(ctx, a.question)
  } catch (e) {
    return { ok: false, error: errText(e) }
  }
}

async function sendText(ctx: NodeContext, text: string): Promise<Sent> {
  const out = await withRefusal(() => withSender(ctx.config.from, () => callTool(ctx, 'sendWhatsAppText', { text: text.slice(0, 1000) })))
  const data = plain(out.data)
  return out.ok ? { ok: true, mode: String(data.mode ?? 'sent'), messageId: typeof data.messageId === 'string' ? data.messageId : null } : { ok: false, error: out.error ?? 'failed' }
}

/** The approved template, with the step's values: digit keys are its {{n}}, `button` the link button's page, `header` its media. */
async function opener(ctx: NodeContext, slug: string): Promise<Sent> {
  try {
    const params = plain(ctx.config.params)
    const variables = Object.fromEntries(Object.entries(params).filter(([k]) => k !== 'button' && k !== 'header'))
    const out = await withRefusal(() => withSender(ctx.config.from, () => sendTemplate(ctx, 'whatsapp', slug, variables, params.button, params.header)))
    const data = plain(out.data)
    return out.ok ? { ok: true, mode: String(data.mode ?? 'sent'), messageId: typeof data.messageId === 'string' ? data.messageId : null } : { ok: false, error: out.error ?? 'failed' }
  } catch (e) {
    return { ok: false, error: errText(e) }
  }
}

/** A send made while the step waits (the reminder, the question after the template), guarded like the first: a replay that went out is not sent again. */
async function sendOnceIn(ctx: NodeContext, tag: string, send: () => Promise<Sent>): Promise<Sent> {
  let got: Sent = { ok: false, error: 'send_unconfirmed' }
  const sub: NodeContext = { ...ctx, node: { ...ctx.node, id: `${ctx.node.id}~${tag}` } }
  const r = await sendOnce(sub, { channel: 'whatsapp', replayed: { kind: 'next', port: 'out', output: { replayed: true } } }, async () => {
    got = await send()
    return { kind: 'next', port: got.ok ? 'out' : 'error', output: {} }
  })
  if (r.kind === 'next' && r.output?.replayed) return { ok: true, mode: 'replayed', messageId: null }
  if (r.kind === 'next' && r.output?.error === 'send_unconfirmed') return { ok: false, error: 'send_unconfirmed' }
  return got
}

/** The answer on the contact, under the step's name, and on their timeline. A failed write never loses the answer for the run. */
async function keep(ctx: NodeContext, a: Asked, v: { answer: string; option: string; media: boolean; messageId: unknown }): Promise<boolean> {
  const value = { question: a.question.slice(0, 300), answer: v.answer.slice(0, 1000), ...(v.option ? { option: v.option } : {}), ...(v.media ? { media: true } : {}), at: ctx.now.toISOString(), run: ctx.run.id }
  try {
    await outreachPool().query(
      `UPDATE outreach_contacts SET extra = jsonb_set(COALESCE(extra, '{}'::jsonb), '{answers}', COALESCE(extra -> 'answers', '{}'::jsonb) || jsonb_build_object($2::text, $3::jsonb)), updated_at = now() WHERE id = $1`,
      [ctx.contact.id, a.saveAs, JSON.stringify(value)]
    )
  } catch {
    return false
  }
  await recordEvent(ctx.contact.id, 'whatsapp_answer', { actor: actorOf(ctx), data: { key: a.saveAs, question: value.question, answer: value.answer, option: v.option || null, message_id: v.messageId ?? null, run_id: ctx.run.id } }).catch(() => {})
  return true
}

async function ask(c: NodeContext): Promise<NodeResult> {
  const ctx = granted(c)
  const kind = askKind(ctx.config.answerType)
  const options = askOptions(kind, ctx.config.options)
  const template = String(ctx.config.template ?? '').trim()
  const templateAsks = ctx.config.templateAsks === true && !!template
  const question = String(ctx.config.question ?? '').trim().slice(0, 1024)
  if (!question && !templateAsks) return failed('no_question')
  if (kind !== 'free' && !options.length) return failed('no_options')
  const { windowOpen } = await import('../../whatsapp')
  const useTemplate = templateAsks || !windowOpen(ctx.contact, ctx.now)
  // WhatsApp lets a business write first only with an approved template.
  if (useTemplate && !template) return failed('window_closed_needs_template')
  const minutes = Math.max(1, minutesOf(ctx.config.timeoutMinutes, 1440))
  const remind = minutesOf(ctx.config.remindAfterMinutes, 0)
  const a: Asked = {
    key: askKey(ctx),
    kind,
    options,
    question: question || `[${template}]`,
    askedAt: ctx.now.toISOString(),
    minutes,
    remindMinutes: remind,
    deadline: at(ctx.now, minutes).toISOString(),
    remindAt: remind > 0 && remind < minutes ? at(ctx.now, remind).toISOString() : null,
    reminded: false,
    via: useTemplate ? 'template' : 'question',
    questionSent: !useTemplate || templateAsks,
    saveAs: keyName(ctx.config.saveAs) || keyName(ctx.node.id) || 'answer',
  }
  return sendOnce(ctx, { channel: 'whatsapp', replayed: { kind: 'wait', wait: waitOf(a), output: { ...a, sent: true, replayed: true } }, unconfirmed: failed('send_unconfirmed', a) }, async () => {
    const t0 = since(ctx)
    const r = useTemplate ? await opener(ctx, template) : await putQuestion(ctx, a)
    if (!r.ok) return STOPS.has(r.error) ? { kind: 'next', port: 'stopped', output: stopped(r.error, a).output } : failed(r.error, a)
    await attributeMessage(ctx, t0)
    const seen = seenPart(seenFailures(ctx.run.context.nodes))
    return { kind: 'wait', wait: waitOf(a), output: { ...a, ...tracked(a, r, t0), ...seen, sent: true, mode: r.mode, messageId: r.messageId } }
  })
}

/** The reminder: inside the window its text (else the question again), outside it, or when the template asks, the template again. */
async function nudge(ctx: NodeContext, a: Asked): Promise<{ sent: Sent; asked: boolean }> {
  const { windowOpen } = await import('../../whatsapp')
  const text = String(ctx.config.reminder ?? '').trim()
  const template = String(ctx.config.template ?? '').trim()
  const question = String(ctx.config.question ?? '').trim()
  const templateAsks = ctx.config.templateAsks === true && !!template
  if (windowOpen(ctx.contact, ctx.now)) {
    if (text) return { sent: await sendText(ctx, text), asked: false }
    if (question && !templateAsks) return { sent: await putQuestion(ctx, a), asked: true }
  }
  return { sent: template ? await opener(ctx, template) : { ok: false, error: 'window_closed' }, asked: false }
}

/** The time ran out: the reminder first if there is one, then "no answer". */
async function lapsed(ctx: NodeContext, a: Asked): Promise<ResumeResult | ReWait> {
  if (!a.remindAt || a.reminded) return { port: 'no_answer', output: { ...summary(a), answer: '', option: '', reason: 'timeout' } }
  if (ctx.dry) return again({ ...a, reminded: true }, { wouldRemind: true })
  const t0 = since(ctx)
  let asked = false
  const r = await sendOnceIn(ctx, 'remind', async () => {
    const n = await nudge(ctx, a)
    asked = n.asked && n.sent.ok
    return n.sent
  })
  if (!r.ok && STOPS.has(r.error)) return stopped(r.error, a)
  if (r.ok) await attributeMessage(ctx, t0).catch(() => {})
  // A reminder that could not go is no reason to give up early: the wait runs to its deadline.
  return again({ ...a, reminded: true, questionSent: a.questionSent || asked }, r.ok ? { remindedAt: ctx.now.toISOString() } : { reminderError: r.error })
}

/** Their first reply to the opening template opened the chat: the question goes now, and its time starts again. */
async function follow(ctx: NodeContext, a: Asked, said: string): Promise<ResumeResult | ReWait> {
  const next: Asked = {
    ...a,
    questionSent: true,
    deadline: at(ctx.now, a.minutes).toISOString(),
    remindAt: !a.reminded && a.remindMinutes > 0 && a.remindMinutes < a.minutes ? at(ctx.now, a.remindMinutes).toISOString() : null,
  }
  if (ctx.dry) return again(next, { openerReply: said.slice(0, 300) })
  const t0 = since(ctx)
  const r = await sendOnceIn(ctx, 'question', () => putQuestion(ctx, a))
  if (!r.ok) return STOPS.has(r.error) ? stopped(r.error, a) : { port: 'failed', output: { ...summary(a), answer: '', option: '', error: r.error } }
  await attributeMessage(ctx, t0).catch(() => {})
  return again({ ...next, ...tracked(next, r, t0) }, { openerReply: said.slice(0, 300) })
}

async function heard(c: NodeContext, event: WorkflowEvent | 'timeout'): Promise<ResumeResult | KeepWaiting | ReWait> {
  const ctx = granted(c)
  const saved = askedOf(ctx.run.context.nodes[ctx.node.id])
  // A dry run parks on the description of the send, not on what a real ask keeps: read the question from the config.
  const kind = askKind(ctx.config.answerType)
  const a: Asked = saved ?? {
    key: '',
    kind,
    options: askOptions(kind, ctx.config.options),
    question: String(ctx.config.question ?? ''),
    askedAt: '',
    minutes: 0,
    remindMinutes: 0,
    deadline: '',
    remindAt: null,
    reminded: true,
    via: 'question',
    questionSent: true,
    saveAs: keyName(ctx.config.saveAs) || keyName(ctx.node.id) || 'answer',
  }
  if (event !== 'timeout' && event.kind === 'contact.stopped') return stopped(String(event.data?.reason ?? 'opted_out'), a)
  const stop = stopOf(ctx.contact)
  if (stop) return stopped(stop, a)
  if (event === 'timeout') return (await missedFailure(ctx, a)) ?? lapsed(ctx, a)
  if (event.kind === MESSAGE_FAILED) return failedMessage(ctx, a, event.data ?? {})
  const d = event.data ?? {}
  const text = typeof d.text === 'string' ? d.text.trim() : ''
  const media = !!d.hasMedia
  if (!text && !media) return { keepWaiting: true }
  const i = pickOption(a, d)
  if (!a.questionSent && i < 0) return follow(ctx, a, text)
  // Any reply answers, a voice note or a picture too; `option` says which option it picked, empty for none.
  const option = i >= 0 ? a.options[i] : ''
  const answer = option || text
  const kept = ctx.dry || !saved ? false : await keep(ctx, a, { answer, option, media, messageId: d.messageId })
  return {
    port: 'answered',
    output: { ...summary(a), answer, option, index: i + 1, text, hasMedia: media, messageId: d.messageId ?? null, answeredAt: ctx.now.toISOString(), saved: kept },
  }
}

export const whatsappAsk: NodeExecutor = { execute: ask, resume: heard }
