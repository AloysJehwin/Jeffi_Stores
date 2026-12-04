import { ask, asData, clip, DATA_RULE, metered, parseJsonObject } from './ai-util'
import { callTool, errText } from './shared'
import type { NodeResult } from '../types'
import type { NodeExecutor } from './types'

// More AI nodes. Same rules as ai.ts: every call goes through the gateway, the customer's text is wrapped as data, and
// a gateway error or an unreadable answer takes the node's safe exit, never a branch the text did not earn.

const VAR_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/
const fail = (e: unknown): NodeResult => ({ kind: 'next', port: 'error', output: { ok: false, error: typeof e === 'string' ? e : errText(e) } })

/** The one of `words` an answer names; null unless exactly one is mentioned. */
export function pickWord<T extends string>(answer: string, words: readonly T[]): T | null {
  const a = answer.toLowerCase()
  const hits = words.filter(w => new RegExp(`\\b${w}\\b`).test(a))
  return hits.length === 1 ? hits[0] : null
}

/** A number the model gave as a number or a numeric string; NaN otherwise. */
const asNumber = (v: unknown): number => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN)

const num = (v: unknown, fallback: number): number => (v === undefined || v === null || v === '' || !Number.isFinite(Number(v)) ? fallback : Number(v))
const clamp100 = (n: number) => Math.min(100, Math.max(0, Math.round(n)))

const aiScoreRaw: NodeExecutor = {
  async execute(ctx) {
    const text = clip(ctx.config.text, 4000)
    const rubric = clip(ctx.config.rubric, 1500)
    if (!text) return fail('no_text')
    if (!rubric) return fail('no_rubric')
    const hot = num(ctx.config.hot, 70)
    const warm = num(ctx.config.warm, 40)
    if (hot < 0 || hot > 100 || warm < 0 || warm >= hot) return fail('invalid_thresholds')
    try {
      const answer = await ask({
        system: `Score the text from 0 to 100 against this rubric (higher means a better match):\n${rubric}\n${DATA_RULE}\nAnswer with one JSON object: {"score": <integer 0 to 100>, "reason": "<one short sentence>"}.`,
        user: asData(text),
        maxTokens: 150,
        json: true,
      })
      const j = parseJsonObject(answer)
      const raw = asNumber(j?.score)
      if (!j || !Number.isFinite(raw)) return fail('unreadable_answer')
      const score = clamp100(raw)
      const band = score >= hot ? 'hot' : score >= warm ? 'warm' : 'cold'
      const name = String(ctx.config.name ?? '').trim()
      return { kind: 'next', port: band, ...(VAR_NAME.test(name) ? { vars: { [name]: score } } : {}), output: { ok: true, score, band, reason: clip(j.reason, 300) } }
    } catch (e) {
      return fail(e)
    }
  },
}

const aiDecideRaw: NodeExecutor = {
  async execute(ctx) {
    const question = clip(ctx.config.question, 500)
    const text = clip(ctx.config.text, 3000)
    if (!question || !text) return { kind: 'next', port: 'unsure', output: { answer: 'unsure', reason: question ? 'no_text' : 'no_question' } }
    try {
      const answer = await ask({
        system: `Answer this yes/no question about the text: ${question}\n${DATA_RULE}\nAnswer with one word: yes, no or unsure. Use unsure when the text does not make it clear.`,
        user: asData(text),
        maxTokens: 10,
      })
      const a = pickWord(answer, ['yes', 'no', 'unsure'] as const) ?? 'unsure'
      return { kind: 'next', port: a, output: { answer: a } }
    } catch (e) {
      return { kind: 'next', port: 'unsure', output: { answer: 'unsure', error: errText(e) } }
    }
  },
}

const aiModerateRaw: NodeExecutor = {
  async execute(ctx) {
    const text = clip(ctx.config.text, 3000)
    if (!text) return { kind: 'next', port: 'safe', output: { verdict: 'safe', reason: 'no_text' } }
    try {
      const answer = await ask({
        system: `Judge a customer's message: abusive (insults, threats, harassment), spam (adverts, scams, junk, repeated nonsense) or safe (anything else, including an angry but civil complaint).\n${DATA_RULE}\nAnswer with one word: safe, abusive or spam. Use safe when unsure.`,
        user: asData(text),
        maxTokens: 10,
      })
      const v = pickWord(answer, ['safe', 'abusive', 'spam'] as const) ?? 'safe'
      return { kind: 'next', port: v, output: { verdict: v } }
    } catch (e) {
      // An outage must not silence a customer: it reads as safe, and the output says why.
      return { kind: 'next', port: 'safe', output: { verdict: 'safe', error: errText(e) } }
    }
  },
}

const unsure = (extra: Record<string, unknown>): NodeResult => ({ kind: 'next', port: 'unsure', output: { answered: false, answer: '', confidence: 0, ...extra } })

/** The store's details and the products matching the question: what the answer may draw on (read tools through invokeTool). */
async function storeFacts(ctx: Parameters<NodeExecutor['execute']>[0], question: string): Promise<string> {
  const [info, products] = await Promise.all([callTool(ctx, 'getStoreInfo', {}), callTool(ctx, 'searchProducts', { query: question.slice(0, 200), limit: 5 })])
  const facts: Record<string, unknown> = {}
  if (info.ok) facts.store = info.data
  if (products.ok) facts.products = (products.data as { products?: unknown } | undefined)?.products ?? []
  return Object.keys(facts).length ? JSON.stringify(facts).slice(0, 4000) : ''
}

const aiAnswerRaw: NodeExecutor = {
  async execute(ctx) {
    const question = clip(ctx.config.question, 1000)
    if (!question) return unsure({ error: 'no_question' })
    const min = Math.min(100, Math.max(0, num(ctx.config.minConfidence, 60)))
    try {
      const facts = await storeFacts(ctx, question)
      if (!facts) return unsure({ error: 'no_context' })
      const style = clip(ctx.config.instruction, 500)
      const out = await ask({
        system: `You answer a customer's question for a store, using only the store facts you are given. Never invent prices, stock, dates, policies or promises; if the facts do not cover the question, say so with confidence 0. Write plain text without markdown, in the customer's language, at most 600 characters.${style ? `\nStyle: ${style}` : ''}\n${DATA_RULE}\nAnswer with one JSON object: {"answer": "<the reply>", "confidence": <integer 0 to 100: how well the facts cover the question>}.`,
        user: `Question:\n${asData(question, 'question')}\nStore facts:\n${asData(facts, 'facts')}`,
        maxTokens: 400,
        hint: 'agent',
        json: true,
      })
      const j = parseJsonObject(out)
      const answer = clip(j?.answer, 600)
      const raw = asNumber(j?.confidence)
      if (!j || !Number.isFinite(raw)) return unsure({ error: 'unreadable_answer' })
      const confidence = clamp100(raw)
      if (!answer || confidence < min) return unsure({ answer, confidence })
      return { kind: 'next', port: 'answered', output: { answered: true, answer, confidence } }
    } catch (e) {
      return unsure({ error: errText(e) })
    }
  },
}

export const aiScore = metered(aiScoreRaw)
export const aiDecide = metered(aiDecideRaw)
export const aiModerate = metered(aiModerateRaw)
export const aiAnswer = metered(aiAnswerRaw)
