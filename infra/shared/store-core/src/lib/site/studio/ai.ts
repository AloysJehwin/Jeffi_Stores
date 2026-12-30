import { AsyncLocalStorage } from 'async_hooks'
import { aiChat, type AiChatMessage } from '@/lib/shared/ai-client'
import { parseAiJson } from '@/lib/auth/ai-scope'
import { platformFunding, runPlatformFunded } from '@/lib/ai/billing'
import { holdMeter, metered } from '@/lib/ai/cost-meter'
import { AI_UNAVAILABLE_MESSAGE, noteSiteAiDown, siteAiKnownDown } from '../ai-status'
import { callEstimateInr } from './cost'

// The studio's model calls: one feature key, tolerant JSON reading (small local models wrap, rename and truncate),
// and a budget. Inside runStudioFunded, usage is platform-funded (lib/ai/billing.ts); the flagship logs text at
// price 0, so the provider cost the gateway reports is also counted here and either total stops the AI. Each call
// reserves its most it can cost (cost.ts) before it runs, so calls in parallel keep the cap; runPageBudget caps one page.

export const STUDIO_FEATURE = 'site_builder'
export const STUDIO_BUDGET_INR = () => Number(process.env.SITE_STUDIO_BUDGET_INR || process.env.SITE_BUILD_BUDGET_INR || 1000)

const spend = new AsyncLocalStorage<{ budgetInr: number; costInr: number; reservedInr: number }>()
const pageSpend = new AsyncLocalStorage<{ cap: number; spent: number; reserved: number }>()

/** The gateway hints the site-writing ('deep') calls may run on instead. */
export type StudioModel = 'deep' | 'agent' | 'fast'
const model = new AsyncLocalStorage<StudioModel>()

/** Runs fn with the studio's site-writing calls on another model (an outreach build runs on a faster one, mid-call). */
export function runStudioWithModel<T>(m: StudioModel, fn: () => Promise<T>): Promise<T> {
  return model.run(m, fn)
}

/** Runs fn as the owner's free generation: platform-funded, stopping AI calls once `budgetInr` is spent. */
export function runStudioFunded<T>(fn: () => Promise<T>, budgetInr = STUDIO_BUDGET_INR(), label = 'site-studio'): Promise<T> {
  return spend.run({ budgetInr, costInr: 0, reservedInr: 0 }, () => runPlatformFunded(label, budgetInr, fn))
}

/** Runs fn with its own cap (₹) inside the run's budget: one page's share of a build. */
export function runPageBudget<T>(capInr: number, fn: () => Promise<T>): Promise<T> {
  return pageSpend.run({ cap: Math.max(0, capInr), spent: 0, reserved: 0 }, fn)
}

/** Inside runStudioFunded: what this run has spent, so a session can carry the rest of its budget to the next request. */
export function studioSpentInr(): number {
  return Math.max(spend.getStore()?.costInr ?? 0, platformFunding()?.spentInr ?? 0)
}

/**
 * What is left of the free generation's budget, of the page's (runPageBudget) or of a metered one
 * (lib/ai/paid-generation.ts), net of what calls in flight reserved; Infinity outside all of them.
 */
export function studioBudgetLeft(): number {
  const s = spend.getStore()
  const own = s ? s.budgetInr - s.costInr - s.reservedInr : Infinity
  const pg = pageSpend.getStore()
  const page = pg ? pg.cap - pg.spent - pg.reserved : Infinity
  return Math.max(0, Math.min(own, page, platformFunding()?.remainingInr ?? Infinity, metered()?.remainingInr ?? Infinity))
}

// Calls waiting for others' holds to settle; woken on every release to look again.
let settling: (() => void)[] = []
// Float sums of holds settle near, not at, zero.
const HELD_EPS = 1e-6
const unhold = (held: number, estimate: number) => (held - estimate < HELD_EPS ? 0 : held - estimate)

/**
 * Holds `estimate` in the run's, the page's and a metered run's budget; the returned release frees it and charges what the call cost.
 * Short only because of calls still in flight, it waits for them; short with nothing held, it throws.
 */
async function reserve(estimate: number): Promise<(costInr: number) => void> {
  const s = spend.getStore()
  const pg = pageSpend.getStore()
  while (studioBudgetLeft() < estimate) {
    const held = (s?.reservedInr ?? 0) + (pg?.reserved ?? 0) + (metered()?.reservedInr ?? 0)
    if (held < HELD_EPS) throw new StudioBudgetError()
    await new Promise<void>(r => settling.push(r))
  }
  if (s) s.reservedInr += estimate
  if (pg) pg.reserved += estimate
  // A metered (paid) run holds on its own meter too; its cost reaches the meter from the gateway client.
  const unmeter = holdMeter(estimate)
  return costInr => {
    unmeter()
    if (s) {
      s.reservedInr = unhold(s.reservedInr, estimate)
      s.costInr += costInr
    }
    if (pg) {
      pg.reserved = unhold(pg.reserved, estimate)
      pg.spent += costInr
    }
    const wake = settling
    settling = []
    wake.forEach(r => r())
  }
}

// Process-wide cap on studio calls in flight: the gateway does not queue Anthropic calls.
const aiLanes = () => Math.max(1, Math.floor(Number(process.env.SITE_STUDIO_AI_CONCURRENCY) || 12))
let active = 0
const waiting: (() => void)[] = []

async function gated<T>(fn: () => Promise<T>): Promise<T> {
  if (active < aiLanes()) active++
  else await new Promise<void>(r => waiting.push(r))
  try {
    return await fn()
  } finally {
    // The slot passes to the next waiter as it is.
    const next = waiting.shift()
    if (next) next()
    else active--
  }
}

const RETRY_WAIT_MS = [2000, 6000]
const TRANSIENT = /HTTP (?:429|5\d\d)\b|overloaded|timed? ?out|timeout|ECONNRESET|circuit is open|concurrency limit/i

function transient(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted || err instanceof StudioAiDownError || err instanceof StudioBudgetError) return false
  if ((err as { retryable?: unknown } | null)?.retryable === true) return true
  return TRANSIENT.test(String((err as Error | null)?.message ?? ''))
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('Stopped'))
    const stop = () => {
      clearTimeout(t)
      reject(new Error('Stopped'))
    }
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', stop)
      resolve()
    }, ms)
    signal?.addEventListener('abort', stop, { once: true })
  })

/** fn, tried again after ~2s and ~6s (with jitter) when it fails on something passing (429, 5xx, a timeout). */
async function retrying<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn()
    } catch (err) {
      if (attempt >= RETRY_WAIT_MS.length || !transient(err, signal)) throw err
      await sleep(RETRY_WAIT_MS[attempt] * (0.75 + Math.random() * 0.5), signal)
    }
  }
}

// ~3.5 characters a token for the studio's mix of English and code.
const tokensIn = (messages: AiChatMessage[]) => Math.ceil(messages.reduce((n, m) => n + (typeof m.content === 'string' ? m.content.length : 0), 0) / 3.5)

export class StudioBudgetError extends Error {
  constructor() {
    super('The free generation budget is spent')
    this.name = 'StudioBudgetError'
  }
}

/** Claude did not answer (the gateway fell back to another model): the studio stops instead of building on it. */
export class StudioAiDownError extends Error {
  constructor() {
    super(AI_UNAVAILABLE_MESSAGE)
    this.name = 'StudioAiDownError'
  }
}

/** For an AI call with a fallback: null on failure, except when Claude is down (the caller stops, not falls back). */
export const orNull = (err: unknown): null => {
  if (err instanceof StudioAiDownError) throw err
  return null
}

export interface ChatOpts {
  maxTokens: number
  temperature?: number
  json?: boolean
  modelHint?: 'deep' | 'copy'
  /** Stops a retry's wait. */
  signal?: AbortSignal
}

/** One model call, counted against the budget; throws StudioBudgetError when what is left cannot cover it. */
export async function chat(messages: AiChatMessage[], o: ChatOpts): Promise<string> {
  if (studioBudgetLeft() <= 0) throw new StudioBudgetError()
  if (siteAiKnownDown()) throw new StudioAiDownError()
  // Site generation runs on Opus (the gateway's deep hint); copy work stays on Haiku.
  const hint = o.modelHint ?? model.getStore() ?? 'deep'
  const release = await reserve(callEstimateInr(hint, o.maxTokens, tokensIn(messages)))
  let cost = 0
  try {
    const r = await retrying(
      () =>
        gated(() =>
          aiChat({
            feature: STUDIO_FEATURE,
            modelHint: hint,
            maxTokens: o.maxTokens,
            temperature: o.temperature ?? 0.7,
            jsonMode: o.json,
            noCache: true,
            messages,
          })
        ),
      o.signal
    )
    cost = Number(r.usage?.costInr ?? 0) || 0
    if (r.provider !== 'anthropic') {
      noteSiteAiDown()
      throw new StudioAiDownError()
    }
    return r.content ?? ''
  } finally {
    release(cost)
  }
}

/** A JSON object from the model, or null; fenced, prefixed or trailing-comma answers are read too. */
export async function askJson<T = Record<string, unknown>>(system: string, user: string, o: Omit<ChatOpts, 'json'>): Promise<T | null> {
  const raw = await chat([{ role: 'system', content: system }, { role: 'user', content: user }], { ...o, json: true })
  return readJson<T>(raw)
}

export function readJson<T = Record<string, unknown>>(raw: string): T | null {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)(?:```|$)/i)?.[1] ?? ''
  for (const s of [raw, fenced]) {
    const direct = parseAiJson<T>(s)
    if (direct && typeof direct === 'object') return direct
    const m = s.match(/\{[\s\S]*\}/)
    if (m) {
      const loose = parseAiJson<T>(m[0].replace(/,\s*([}\]])/g, '$1'))
      if (loose && typeof loose === 'object') return loose
    }
  }
  return null
}

/** The first list in an object under any of `keys` (models rename lists), else []. */
export function listOf(o: unknown, ...keys: string[]): unknown[] {
  if (Array.isArray(o)) return o
  if (!o || typeof o !== 'object') return []
  const rec = o as Record<string, unknown>
  for (const k of keys) if (Array.isArray(rec[k])) return rec[k] as unknown[]
  return (Object.values(rec).find(Array.isArray) as unknown[] | undefined) ?? []
}

export const str = (v: unknown, max: number, d = '') => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : d)

/** Like str, for text the owner reads: a longer one is cut at a word and ends in "…", never mid-word. */
export function clip(v: unknown, max: number, d = ''): string {
  const s = str(v, Infinity)
  if (!s) return d
  if (s.length <= max) return s
  const cut = s.slice(0, max - 1).replace(/\s+\S*$/, '')
  // Not on a dangling "in a" or a comma.
  const tidy = cut.replace(/(\s+(a|an|the|and|or|of|in|on|at|to|for|with|by|as|from|into|its|their))+$/i, '').replace(/[\s,;:.\-–—]+$/, '')
  return `${tidy || s.slice(0, max - 1)}…`
}

// Seeded choices: one brief always makes the same picks for the same salt, another brief (or seed) makes others.
export function rng(seed: number, salt = '') {
  let h = seed >>> 0
  for (let i = 0; i < salt.length; i++) h = Math.imul(h ^ salt.charCodeAt(i), 2654435761) >>> 0
  return () => {
    h = (h + 0x6d2b79f5) >>> 0
    let t = h
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const pick = <T>(r: () => number, list: readonly T[]): T => list[Math.floor(r() * list.length) % list.length]

export function shuffle<T>(r: () => number, list: readonly T[]): T[] {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

export const newSeed = () => Math.floor(Math.random() * 2 ** 31)
