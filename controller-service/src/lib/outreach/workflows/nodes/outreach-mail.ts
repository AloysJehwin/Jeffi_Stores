import { FROM_CONTACT, FROM_SHOP_LIST } from '@controller/lib/store-preview/refusal'
import { beginMails } from '../../mail/begin'
import { LookupFailed } from '../../mail/check'
import { FOLLOW_UPS_MAX, type MailState } from '../../mail/model'
import { MAIL_EVENT, threadByToken, type Thread } from '../../mail/threads'
import { countryCode } from '../../shops/country'
import type { NodeResult, WaitSpec } from '../types'
import { actorOf, at, errText } from './shared'
import { stepKey, type KeepWaiting, type NodeContext, type NodeExecutor, type ResumeResult, type ReWait } from './types'

// "Make a store preview" and "Email a business and wait". The mails live in outreach_mail_threads and go out by
// themselves (mail/send.ts); this step writes them and waits until they have ended. That row is the truth and the event only
// a nudge, so without one the step looks for itself every few days.

const LOOK_MINUTES = 3 * 24 * 60
const LOOKUP_MINUTES = 20

const text = (v: unknown, max: number) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '').trim().slice(0, max)
const days = (v: unknown, fallback: number, max: number) => {
  const n = Math.round(Number(v))
  return n >= 1 ? Math.min(n, max) : fallback
}

const waitFor = (key: string, now: Date): Omit<WaitSpec, 'nodeId'> => ({ event: 'custom', match: { name: MAIL_EVENT, key }, timeoutAt: at(now, LOOK_MINUTES).toISOString() })
const written = (t: Thread) => ({ key: t.token, address: t.address, test: t.test, state: t.state })
const failed = (error: string, output: Record<string, unknown> = {}): NodeResult => ({ kind: 'next', port: 'failed', output: { ...output, state: 'failed', error } })

async function write(ctx: NodeContext): Promise<NodeResult> {
  const c = ctx.config
  const followUps = Array.from({ length: FOLLOW_UPS_MAX }, (_, i) => ({ body: text(c[`followUp${i + 1}`], 5000), afterDays: days(c[`followUp${i + 1}Days`], 5, 30) }))
  try {
    const r = await beginMails({
      to: text(c.to, 300), name: text(c.name, 120), country: text(c.country, 60), region: text(c.region, 10), foundOn: text(c.foundOn, 200), seen: text(c.seen, 500), shopId: text(c.shopId, 40),
      previewUrl: text(c.preview, 300), subject: text(c.subject, 200), body: text(c.body, 5000), followUps: followUps.filter(f => f.body), waitDays: days(c.waitDays, 10, 60),
      testRun: !!ctx.run.is_test, run: { id: ctx.run.id, key: `${ctx.node.id}:${stepKey(ctx)}`, workflowId: ctx.workflow.id },
    })
    if ('thread' in r) return { kind: 'wait', wait: waitFor(r.thread.token, ctx.now), output: written(r.thread) }
    if (r.refused === 'no_contact') return { kind: 'next', port: 'stopped', output: { state: 'stopped', reason: r.refused } }
    return failed(r.refused, r.meant ? { meant: r.meant } : {})
  } catch (e) {
    if (e instanceof LookupFailed) return { kind: 'delay', until: at(ctx.now, LOOKUP_MINUTES).toISOString(), blocked: true, reason: 'lookup_failed' }
    return failed(errText(e))
  }
}

const EXITS: readonly MailState[] = ['replied', 'no_answer', 'stopped', 'failed']

async function look(ctx: NodeContext, event: unknown): Promise<ResumeResult | KeepWaiting | ReWait> {
  const kept = (ctx.run.context.nodes[ctx.node.id] ?? {}) as Record<string, unknown>
  const key = String(kept.key ?? '')
  const later = (output: Record<string, unknown>): KeepWaiting | ReWait => (event === 'timeout' ? { kind: 'wait', wait: waitFor(key, ctx.now), output } : { keepWaiting: true })
  let t: Thread | null
  try {
    t = await threadByToken(key)
  } catch {
    return later(kept)
  }
  // Gone: somebody had their data deleted.
  if (!t) return { port: 'stopped', output: { state: 'stopped', reason: 'deleted' } }
  if (!EXITS.includes(t.state)) return later(written(t))
  const why = t.state === 'failed' ? { error: t.reason ?? 'failed' } : { reason: t.reason ?? '' }
  return { port: t.state, output: { ...written(t), ...why, answer: t.answer ?? '' } }
}

const emailOutreach: NodeExecutor = { execute: write, resume: look }

/** Lines, or one line with commas; the comma before a price stays: "Cotton saree, 899". */
const productList = (s: string) => (s.includes('\n') ? s.split('\n') : s.split(/,(?!\s*[\d\p{Sc}])/u))

const storePreview: NodeExecutor = {
  async execute(ctx) {
    const c = ctx.config
    const shopId = text(c.shopId, 40)
    // Tied to who it is for: their "Remove" is then a no from them.
    const [source, sourceRef] = shopId ? [FROM_SHOP_LIST, shopId] : ctx.contact.id ? [FROM_CONTACT, ctx.contact.id] : [null, null]
    try {
      const { previewFromWords } = await import('@controller/lib/store-preview/words')
      const r = await previewFromWords(
        {
          name: text(c.name, 200), category: text(c.category, 200), sells: productList(text(c.products, 3000)), city: text(c.city, 80), country: countryCode(text(c.country, 60)),
          language: text(c.language, 20), colours: text(c.colours, 200), source, sourceRef,
        },
        actorOf(ctx)
      )
      return r.ok ? { kind: 'next', port: 'ok', output: { url: r.url, ownProducts: r.ownProducts, expiresAt: r.expiresAt } } : { kind: 'next', port: 'error', output: { error: r.error } }
    } catch (e) {
      return { kind: 'next', port: 'error', output: { error: errText(e) } }
    }
  },
}

export const OUTREACH_MAIL_EXECUTORS: Record<string, NodeExecutor> = { 'email.outreach': emailOutreach, 'store.preview': storePreview }
