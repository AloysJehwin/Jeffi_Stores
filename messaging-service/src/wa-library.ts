import type pg from 'pg'
import { z } from 'zod'
import { LIBRARY_AUDIENCES, LIBRARY_LOCALES, libraryEnglish, librarySeed, libraryWords, type LibraryEntry } from '../seed/library.js'
import type { TemplateSeed } from '../seed/catalog.js'
import { poolsForTenant } from './pools.js'
import * as tpl from './templates-v2.js'
import { tenantSender } from './providers/senders.js'
import { messagingProvider } from './providers/policy.js'

type Db = pg.Pool | pg.PoolClient

// The WhatsApp template library (seed/library) as a store uses it: browse it, and add picks as the store's own templates
// plus a queue row each, which the Meta sync submits to the store's own number (wa-meta.ts submitLibraryQueue).

export const LIBRARY_LANGUAGES = ['en', ...LIBRARY_LOCALES] as const
// Meta allows 100 new templates an hour per account; the rest is margin for the owner's own.
export const HOURLY_LIMIT = 90
export const MAX_COPIES = 1100

type Words = { body: string; buttons?: string[] }
interface Item { entry: LibraryEntry; domain: string; words: Partial<Record<string, Words>> }

let cache: { items: Item[]; bySlug: Map<string, Item> } | null = null
function library() {
  if (cache) return cache
  const en = libraryEnglish()
  const words = libraryWords()
  const items = Object.entries(en).flatMap(([domain, entries]) => entries.map((entry): Item => ({
    entry, domain,
    words: Object.fromEntries(LIBRARY_LOCALES.flatMap(l => (words[l]?.[domain]?.[entry.slug] ? [[l, words[l][domain][entry.slug]]] : []))),
  })))
  cache = { items, bySlug: new Map(items.map(i => [i.entry.slug, i])) }
  return cache
}

const localesOf = (i: Item) => ['en', ...LIBRARY_LOCALES.filter(l => i.words[l])]
// Owner templates speak for the platform to a store owner: no store sends them.
const visible = (i: Item, tenantId: string) => i.entry.audience !== 'owner' || tenantId === tpl.PLATFORM_TENANT_ID

export const isLibrarySlug = (slug: string) => library().bySlug.has(slug)

/** One library copy as a seed; null when the slug or that language is not in the library. */
export function librarySeedFor(slug: string, locale = 'en'): TemplateSeed | null {
  const i = library().bySlug.get(slug)
  if (!i) return null
  if (locale === 'en') return librarySeed(i.entry)
  const w = i.words[locale]
  return w ? librarySeed(i.entry, locale, w) : null
}

const noTable = (e: any) => e?.code === '42P01'
const rowsOr = <T>(p: Promise<{ rows: T[] }>) => p.then(r => r.rows).catch(e => { if (noTable(e)) return [] as T[]; throw e })
const key = (slug: string, locale: string) => `${slug}|${locale}`

export interface CopyState { state: string; reason?: string | null; held?: string | null }

/** Each library copy this store has: queued, installed only, or what Meta holds for it. Installed = its template exists. */
async function statesOf(pool: Db, tenantId: string) {
  const [queue, meta, installed] = await Promise.all([
    rowsOr(pool.query<{ slug: string; locale: string; held: string | null }>(`SELECT slug, locale, held FROM wa_meta_template_queue`)),
    rowsOr(pool.query<{ slug: string; locale: string; status: string; reason: string | null }>(`SELECT slug, locale, status, reason FROM wa_meta_templates`)),
    rowsOr(pool.query<{ slug: string; locale: string }>(
      `SELECT f.slug, v.locale FROM template_family f
         JOIN template t ON t.family_id=f.id AND t.channel='whatsapp' AND t.status <> 'archived'
         JOIN template_variant v ON v.template_id=t.id
        WHERE f.tenant_id=$1 AND f.space='store' AND 'library' = ANY(f.tags)`, [tenantId])),
  ])
  const states = new Map<string, CopyState>()
  for (const r of installed) states.set(key(r.slug, r.locale), { state: 'installed' })
  for (const r of queue) states.set(key(r.slug, r.locale), { state: 'queued', held: r.held })
  // A failed row is retried from the queue, so it still shows as failed with its reason.
  for (const r of meta) if (isLibrarySlug(r.slug)) states.set(key(r.slug, r.locale), { state: r.status, reason: r.reason })
  return { states, installed: new Set(installed.map(r => key(r.slug, r.locale))), meta: new Map(meta.map(r => [key(r.slug, r.locale), r.status])) }
}

export const LibraryQuery = z.object({
  domain: z.string().max(40).optional(),
  audience: z.enum(LIBRARY_AUDIENCES).optional(),
  category: z.enum(['UTILITY', 'MARKETING']).optional(),
  q: z.string().max(100).optional(),
  lang: z.enum(LIBRARY_LANGUAGES).default('en'),
  added: z.enum(['0', '1']).optional(),
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(50),
})

function view(i: Item, lang: string, states: Map<string, CopyState>) {
  const e = i.entry
  const w = lang === 'en' ? undefined : i.words[lang]
  const buttons = e.buttons?.type === 'url' ? [w?.buttons?.[0] ?? e.buttons.label]
    : e.buttons?.type === 'quick_reply' ? e.buttons.labels.map((l, n) => w?.buttons?.[n] ?? l) : []
  const locales = localesOf(i)
  return {
    slug: e.slug, domain: i.domain, name: e.name, use_case: e.use_case, audience: e.audience, category: e.meta_category,
    lang: w ? lang : 'en', body: w?.body ?? e.body, samples: e.samples, button_type: e.buttons?.type ?? null, buttons, locales,
    added: Object.fromEntries(locales.flatMap(l => { const s = states.get(key(e.slug, l)); return s ? [[l, s]] : [] })),
  }
}

/** Where added templates go: only a store's own Meta number takes them (the sync submits to its WABA). */
async function accountOf(tenantId: string, states: Map<string, CopyState>) {
  const sender = await tenantSender(tenantId, 'whatsapp', 'inbox').catch(() => null)
  const provider = sender?.provider ?? (await messagingProvider(tenantId, 'whatsapp').catch(() => null)) ?? null
  const queued = [...states.values()].filter(s => s.state === 'queued')
  return { provider, meta_number: sender?.provider === 'meta', queued: queued.length, held: queued.filter(s => s.held).length, hourly_limit: HOURLY_LIMIT }
}

export async function listLibrary(tenantId: string, query: unknown) {
  const f = LibraryQuery.parse(query ?? {})
  const pool = (await poolsForTenant(tenantId)).pools.tenant
  const { states } = await statesOf(pool, tenantId)
  const all = library().items.filter(i => visible(i, tenantId))
  const addedSlugs = new Set([...states.keys()].map(k => k.split('|')[0]))
  const needle = f.q?.trim().toLowerCase()
  const text = (i: Item) => [i.entry.slug, i.entry.name, i.entry.use_case, i.entry.body, i.words[f.lang]?.body ?? ''].join('\n').toLowerCase()
  const match = all.filter(i =>
    (!f.domain || i.domain === f.domain) && (!f.audience || i.entry.audience === f.audience) && (!f.category || i.entry.meta_category === f.category)
    && (!f.added || (f.added === '1') === addedSlugs.has(i.entry.slug)) && (!needle || text(i).includes(needle)))
  const domains = [...all.reduce((m, i) => m.set(i.domain, (m.get(i.domain) ?? 0) + 1), new Map<string, number>())].map(([id, count]) => ({ id, count }))
  return {
    domains,
    languages: LIBRARY_LANGUAGES,
    audiences: LIBRARY_AUDIENCES.filter(a => a !== 'owner' || tenantId === tpl.PLATFORM_TENANT_ID),
    total: match.length,
    items: match.slice(f.offset, f.offset + f.limit).map(i => view(i, f.lang, states)),
    account: await accountOf(tenantId, states),
  }
}

export const LibraryPicks = z.object({
  templates: z.array(z.object({ slug: z.string().min(1).max(120), locales: z.array(z.enum(LIBRARY_LANGUAGES)).min(1).max(LIBRARY_LANGUAGES.length) })).min(1).max(200),
})
const err = (status: number, code: string, message: string) => Object.assign(new Error(message), { status, code })

function copiesOf(body: unknown) {
  const { templates } = LibraryPicks.parse(body)
  const seen = new Set<string>()
  const copies = templates.flatMap(t => t.locales.map(locale => ({ slug: t.slug, locale }))).filter(c => !seen.has(key(c.slug, c.locale)) && !!seen.add(key(c.slug, c.locale)))
  if (copies.length > MAX_COPIES) throw err(400, 'too_many', `Add at most ${MAX_COPIES} template copies at a time (each language is one)`)
  return copies
}

/** Who adds: a store, the flagship as a store, or the controller for the platform. */
type Adder = 'store' | 'flagship' | 'controller'

// A store's own template never shadows a standard, the flagship's own never takes a standard's slug, and the controller
// adds a language to its own library template but never writes over another one.
async function clash(pools: tpl.Pools, by: Adder, slug: string): Promise<string | null> {
  if (by === 'store') return (await tpl.isStandard(pools, 'whatsapp', slug)) ? 'standard' : null
  const fam = await tpl.flagshipFamily(pools, slug)
  if (!fam) return null
  return (by === 'flagship' ? fam.flagship_only : !fam.flagship_only && fam.tags?.includes('library')) ? null : 'standard'
}

/** Installs the picked copies as the store's own WhatsApp templates and queues each for its Meta number. The controller's
 *  picks (`master`) stay in the controller until they are marked for the stores. Idempotent: an installed copy is not
 *  written again, a submitted one not queued. */
export async function addLibrary(tenantId: string, body: unknown, master = false) {
  const copies = copiesOf(body)
  const { pool, pools } = await poolsForTenant(tenantId)
  const by: Adder = tenantId !== tpl.PLATFORM_TENANT_ID ? 'store' : master ? 'controller' : 'flagship'
  const { installed, meta } = await statesOf(pool, tenantId)
  const skipped: Array<{ slug: string; locale: string; reason: string }> = []
  const clashes = new Map<string, string | null>()
  let added = 0, queued = 0
  for (const c of copies) {
    const item = library().bySlug.get(c.slug)
    const seed = item && visible(item, tenantId) ? librarySeedFor(c.slug, c.locale) : null
    if (!seed) { skipped.push({ ...c, reason: item && visible(item, tenantId) ? 'no_language' : 'unknown' }); continue }
    if (!clashes.has(c.slug)) clashes.set(c.slug, await clash(pools, by, c.slug))
    const why = clashes.get(c.slug)
    if (why) { skipped.push({ ...c, reason: why }); continue }
    const k = key(c.slug, c.locale)
    if (!installed.has(k)) {
      const { dltTemplateId: _dlt, ...rest } = seed
      await tpl.upsertTemplate(pool, tenantId, { ...rest, publish: true }, 'store',
        by === 'store' ? {} : by === 'flagship' ? { flagshipOnly: true } : { flagshipOnly: false, stores: 'private' })
      added++
    }
    // Already at Meta (any state but a failed try): nothing to submit.
    const status = meta.get(k)
    if (status && status !== 'failed') { if (installed.has(k)) skipped.push({ ...c, reason: 'already_added' }); continue }
    const r = await pool.query(`INSERT INTO wa_meta_template_queue (slug, locale) VALUES ($1,$2) ON CONFLICT (slug, locale) DO NOTHING`, [c.slug, c.locale])
    if (r.rowCount) queued++
    else if (installed.has(k)) skipped.push({ ...c, reason: 'already_added' })
  }
  return { installed: added, queued, skipped }
}

/** Takes picked copies out of the queue before they go to Meta; their templates stay. */
export async function removeFromQueue(tenantId: string, body: unknown) {
  const copies = copiesOf(body)
  const pool = (await poolsForTenant(tenantId)).pools.tenant
  const r = await pool.query(
    `DELETE FROM wa_meta_template_queue q USING unnest($1::text[], $2::text[]) AS c(slug, locale) WHERE q.slug=c.slug AND q.locale=c.locale`,
    [copies.map(c => c.slug), copies.map(c => c.locale)]).catch(e => { if (noTable(e)) return { rowCount: 0 }; throw e })
  return { removed: r.rowCount ?? 0 }
}

export interface QueueRow { slug: string; locale: string; queued_at: string; held: string | null }
export const queueRows = (pool: Db) =>
  rowsOr(pool.query<QueueRow>(`SELECT slug, locale, queued_at, held FROM wa_meta_template_queue ORDER BY queued_at, slug, locale`))
