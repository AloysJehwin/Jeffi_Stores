import { createHash } from 'node:crypto'
import { isLocale, LOCALE_INFO, type Locale } from '@jeffi/i18n'
import { controlPlanePool } from '@/lib/tenant-registry/shared'
import { aiChat } from '@/lib/shared/ai-client'
import { collect, fieldKey, inPlace, isTranslatable, replaceFrom, walkDoc, type TextVisit } from '@/lib/site/translatable'
import type { ShowcaseBusiness, ShowcaseContent, ShowcaseSite } from './types'
import { cleanWords, freshReading, tradeOf, WORD_KEYS, wordsView, type ShowcaseWords, type WordKey } from './words'

// The Multilingual add-on (a showcase_multilingual line per site, ₹99/month): the footer switcher and the page translated
// into the visitor's language, both only while the line is paid on a running autopay subscription. Translations are
// made through the AI gateway on the first visit in a language, kept per site and language, and remade only for the
// texts that changed. The platform pays for them, up to a monthly cap per site.

export const SHOWCASE_TRANSLATION_FEATURE = 'showcase_translation'
/** What the platform spends on one site's translations in a month (₹); past it the page stays in its own language. */
export const SHOWCASE_TRANSLATION_BUDGET_INR = 25
/** And the most gateway calls a month, whatever they cost, so a loop of edits cannot run on. */
export const SHOWCASE_TRANSLATION_MAX_CALLS = 300

const CHUNK_CHARS = 5000
const CHUNK_ITEMS = 40
const GATE_TTL_MS = 60_000

type Site = Pick<ShowcaseSite, 'id' | 'tenantId'>
export type TranslatableSite = Pick<ShowcaseSite, 'business' | 'content' | 'page'>

// ── The gate ─────────────────────────────────────────────────────────────────────────────────────

/** A paying line: active, or ending but not yet over, on a subscription that is running (not halted, cancelled or unapproved). */
export const MULTILINGUAL_ACTIVE_SQL = `SELECT 1 FROM billing_lines l
    JOIN billing_subscriptions b ON b.id = l.subscription_id AND b.is_current
   WHERE l.tenant_id = $1 AND l.kind = 'showcase_multilingual' AND l.ref = $2
     AND (l.status = 'active' OR (l.status = 'ending' AND l.ends_at > now()))
     AND b.status IN ('authenticated', 'active', 'pending')
   LIMIT 1`

const gate = new Map<string, { at: number; on: boolean }>()

/** Whether the site shows the footer and translates: the one decision both read. Cached for a minute. */
export async function showcaseMultilingualActive(site: Site): Promise<boolean> {
  if (!site.tenantId) return false
  const hit = gate.get(site.id)
  if (hit && Date.now() - hit.at < GATE_TTL_MS) return hit.on
  const on = await controlPlanePool()
    .query(MULTILINGUAL_ACTIVE_SQL, [site.tenantId, site.id])
    .then(r => r.rows.length > 0)
    .catch(() => false)
  gate.set(site.id, { at: Date.now(), on })
  if (gate.size > 5000) gate.delete(gate.keys().next().value!)
  return on
}

export const resetMultilingualGate = () => gate.clear()

// ── The texts ────────────────────────────────────────────────────────────────────────────────────

const kindOf = (s: string) => (s.length > 120 || s.includes('\n') ? 'long' : 'short')

/** Every translatable text of a site (its page, business and content) under a stable key, and put back. One walk does both. */
const usesWords = (page: TranslatableSite['page']) =>
  !!page && Object.values(page.blocks ?? {}).some(b => String((b?.props as { source?: unknown } | undefined)?.source ?? '').includes('<Words'))

export function walkSiteTexts(site: TranslatableSite, visit: TextVisit): TranslatableSite {
  const put = (path: string, v: unknown, group: string, part: string, n: number | null): string => {
    if (!isTranslatable(v)) return v as string
    const out = visit(fieldKey(path), v.trim(), kindOf(v), { group, part, n })
    return out === undefined || !out.trim() ? v : inPlace(v, out)
  }
  const each = <T extends object>(rows: T[] | undefined, name: string, parts: string[]) =>
    (rows ?? []).map((row, i) => {
      const next = { ...row } as Record<string, unknown>
      for (const p of parts) if (typeof next[p] === 'string') next[p] = put(`${name}.${i}.${p}`, next[p], name, p, i + 1)
      return next as unknown as T
    })

  const b = site.business
  const business: ShowcaseBusiness = { ...b }
  for (const p of ['tagline', 'profession', 'about', 'hours'] as const) if (typeof b[p] === 'string') business[p] = put(`biz.${p}`, b[p], 'business', p, null)

  const c = site.content
  const words = c.words ? Object.fromEntries(Object.entries(c.words).map(([k, v]) => [k, k === 'trade' || typeof v !== 'string' ? v : put(`words.${k}`, v, 'words', k, null)])) : null
  // A page that shows <Words> is read in all of them, the starting ones too (its trade's texts and those made from the
  // business's details): translated into the copy's words, with the trade they came from, which the translated
  // profession and services could no longer tell.
  const trade = c.words?.trade ?? tradeOf(b.profession, c.services, freshReading(c.words))
  const own = cleanWords(c.words)
  const shown = usesWords(site.page) ? wordsView(c.words, b, trade) : null
  const started: Partial<Record<WordKey, string>> = {}
  for (const k of shown ? WORD_KEYS.filter(k => !own[k] && shown[k]) : []) {
    const out = put(`words.${k}`, shown![k], 'words', k, null)
    if (out !== shown![k]) started[k] = out
  }
  const content: ShowcaseContent = {
    ...c,
    services: each(c.services, 'svc', ['title', 'description', 'price']),
    work: each(c.work, 'work', ['title', 'description']),
    reviews: each(c.reviews, 'rev', ['quote']),
    stats: each(c.stats, 'stat', ['label']),
    faqs: each(c.faqs, 'faq', ['q', 'a']),
    ...(c.pictures ? { pictures: each(c.pictures, 'pic', ['alt']) } : {}),
    // A ready-made design's words; the trade is a key, not a text.
    ...(words || Object.keys(started).length ? { words: { ...words, ...started, ...(Object.keys(started).length ? { trade } : {}) } as ShowcaseWords } : {}),
  }
  return { business, content, page: site.page ? walkDoc(site.page, visit) : site.page }
}

const itemHash = (text: string) => createHash('sha1').update(text).digest('hex').slice(0, 12)

export function siteTexts(site: TranslatableSite) {
  return collect(v => walkSiteTexts(site, v))
}

export const contentHash = (texts: { key: string; text: string }[]) =>
  createHash('sha256').update(JSON.stringify(texts.map(t => [t.key, t.text]))).digest('hex')

// ── Translating ──────────────────────────────────────────────────────────────────────────────────

type Stored = Record<string, { h: string; t: string }>
const month = () => new Date().toISOString().slice(0, 7) + '-01'

async function overBudget(siteId: string): Promise<boolean> {
  const r = await controlPlanePool().query<{ spent_inr: string; calls: number }>(`SELECT spent_inr, calls FROM showcase_translation_usage WHERE site_id = $1 AND month = $2`, [siteId, month()])
  const row = r.rows[0]
  return !!row && (Number(row.spent_inr) >= SHOWCASE_TRANSLATION_BUDGET_INR || row.calls >= SHOWCASE_TRANSLATION_MAX_CALLS)
}

async function recordSpend(siteId: string, costInr: number) {
  await controlPlanePool().query(
    `INSERT INTO showcase_translation_usage (site_id, month, spent_inr, calls) VALUES ($1, $2, $3, 1)
     ON CONFLICT (site_id, month) DO UPDATE SET spent_inr = showcase_translation_usage.spent_inr + $3, calls = showcase_translation_usage.calls + 1, updated_at = now()`,
    [siteId, month(), Math.max(0, costInr)]
  )
}

export function chunks<T extends { text: string }>(items: T[]): T[][] {
  const out: T[][] = []
  let cur: T[] = []
  let size = 0
  for (const it of items) {
    if (cur.length && (cur.length >= CHUNK_ITEMS || size + it.text.length > CHUNK_CHARS)) {
      out.push(cur)
      cur = []
      size = 0
    }
    cur.push(it)
    size += it.text.length
  }
  if (cur.length) out.push(cur)
  return out
}

/** One gateway call: the texts in, the same number out. null when the answer does not line up. */
async function translateChunk(texts: string[], from: Locale, to: Locale): Promise<{ out: string[]; costInr: number; model: string } | null> {
  const res = await aiChat({
    feature: SHOWCASE_TRANSLATION_FEATURE,
    modelHint: 'fast',
    jsonMode: true,
    temperature: 0.2,
    billing: false,
    cacheNamespace: 'platform',
    maxTokens: 4000,
    messages: [
      {
        role: 'system',
        content: `You translate the text of a small business website from ${LOCALE_INFO[from].english} to ${LOCALE_INFO[to].english}. Keep brand and person names, numbers, prices, URLs, emoji and any HTML tags exactly as they are. Reply with JSON only: {"t": [...]} holding one translation per input, in the same order.`,
      },
      { role: 'user', content: JSON.stringify({ t: texts }) },
    ],
  })
  let parsed: unknown
  try {
    parsed = JSON.parse(res.content)
  } catch {
    return null
  }
  const out = (parsed as { t?: unknown })?.t
  if (!Array.isArray(out) || out.length !== texts.length || out.some(x => typeof x !== 'string')) return null
  return { out: out as string[], costInr: Number(res.usage?.costInr ?? 0), model: res.model }
}

const inflight = new Map<string, Promise<TranslatableSite | null>>()
const failed = new Map<string, number>()
const RETRY_AFTER_MS = 5 * 60_000

/** The site's page and texts in `to`; null to keep them as written (same language, no budget left, or the gateway failed). */
export function translateShowcase(site: Site & TranslatableSite, to: Locale, from: Locale = 'en'): Promise<TranslatableSite | null> {
  if (to === from || !isLocale(to)) return Promise.resolve(null)
  const key = `${site.id}:${to}`
  const running = inflight.get(key)
  if (running) return running
  const p = run(site, to, from, key).finally(() => inflight.delete(key))
  inflight.set(key, p)
  return p
}

async function run(site: Site & TranslatableSite, to: Locale, from: Locale, key: string): Promise<TranslatableSite | null> {
  const pool = controlPlanePool()
  const texts = siteTexts(site)
  if (!texts.length) return null
  const hash = contentHash(texts)
  const row = (await pool.query<{ content_hash: string; strings: Stored }>(`SELECT content_hash, strings FROM showcase_translations WHERE site_id = $1 AND locale = $2`, [site.id, to])).rows[0]
  const have: Stored = row?.strings ?? {}
  const fresh = (t: { key: string; text: string }) => have[t.key]?.h === itemHash(t.text)
  const missing = row?.content_hash === hash ? [] : texts.filter(t => !fresh(t))
  let model: string | null = null

  if (missing.length && (failed.get(`${key}:${hash}`) ?? 0) < Date.now() && !(await overBudget(site.id))) {
    let complete = true
    for (const part of chunks(missing)) {
      if (await overBudget(site.id)) {
        complete = false
        break
      }
      const r = await translateChunk(part.map(t => t.text), from, to).catch(() => null)
      if (!r) {
        complete = false
        failed.set(`${key}:${hash}`, Date.now() + RETRY_AFTER_MS)
        break
      }
      await recordSpend(site.id, r.costInr).catch(() => {})
      model = r.model
      part.forEach((t, i) => (have[t.key] = { h: itemHash(t.text), t: r.out[i] }))
    }
    // The hash is kept only for a whole page; a partial one is finished on a later visit.
    await pool
      .query(
        `INSERT INTO showcase_translations (site_id, locale, content_hash, strings, model) VALUES ($1, $2, $3, $4::jsonb, $5)
         ON CONFLICT (site_id, locale) DO UPDATE SET content_hash = $3, strings = $4::jsonb, model = COALESCE($5, showcase_translations.model), updated_at = now()`,
        [site.id, to, complete ? hash : (row?.content_hash ?? ''), JSON.stringify(have), model]
      )
      .catch(() => {})
  }

  const found = new Map<string, string>()
  for (const t of texts) if (fresh(t)) found.set(t.key, have[t.key].t)
  if (!found.size) return null
  return walkSiteTexts(site, replaceFrom(found))
}
