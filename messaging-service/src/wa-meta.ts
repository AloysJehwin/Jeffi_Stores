import type pg from 'pg'
import { formatMetaTemplateRef, metaSamples, parseAwsTemplateRef, placeholders, planSlots, validateForMeta, type WaBlocks } from '@jeffi/api-contracts'
import { scopeSql, type ServiceScope } from '@jeffi/tenancy'
import { trackWork } from '@jeffi/tenancy/src/lifecycle'
import { db } from './db.js'
import { poolsForTenant } from './pools.js'
import * as tpl from './templates-v2.js'
import * as meta from './providers/meta.js'
import { messagingProvider } from './providers/policy.js'
import { tenantSender, type TenantSender } from './providers/senders.js'
import { awsTemplate } from './wa-approval.js'
import { onlyLeader } from './leader.js'
import { HOURLY_LIMIT, isLibrarySlug, librarySeedFor, queueRows, type QueueRow } from './wa-library.js'
import { CATALOG, platformOwn, type TemplateSeed } from '../seed/catalog.js'

type Db = pg.Pool | pg.PoolClient

// A store's own WhatsApp templates on its Meta number (tenant_messaging_senders provider 'meta'): the inbox template set is
// submitted to the STORE'S WABA straight through the Graph API and tracked in the store-DB table wa_meta_templates.

export interface MetaTemplateRow {
  slug: string; locale: string; meta_name: string; ref: string | null; category: string | null; status: string
  meta_template_id: string | null; reason: string | null; body: string | null; submitted_at: string | null; checked_at: string | null; updated_at: string
}
export interface TemplateOption {
  slug: string; name: string; body: string; variables: string[]; category: string; header: 'document' | 'image' | null; approved: boolean
}

const COLS = 'slug, locale, meta_name, ref, category, status, meta_template_id, reason, body, submitted_at, checked_at, updated_at'
const noTable = (e: any) => e?.code === '42P01'
const err = (status: number, code: string, message: string) => Object.assign(new Error(message), { status, code })

/** Catalog WhatsApp templates a store may send from the inbox: UTILITY, no outreach, no OTP (the 'inbox' ones plus every utility message). */
export const inboxCatalog = (): TemplateSeed[] =>
  CATALOG.filter(t => t.channel === 'whatsapp' && t.meta_category === 'UTILITY' && !t.tags?.includes('outreach') && t.slug !== 'otp/verify' && !t.slug.startsWith('otp/'))

/** Everything a store's own number may send, so none of it fails once the number carries its WhatsApp: the inbox set plus
 *  OTP and marketing. What the platform sends for itself goes out from its own numbers only. */
export const storeCatalog = (tenantId: string): TemplateSeed[] =>
  CATALOG.filter(t => t.channel === 'whatsapp' && (!platformOwn(t) || tenantId === tpl.PLATFORM_TENANT_ID))

const seedOf = (m: tpl.WaStandard): TemplateSeed => ({
  slug: m.slug, channel: 'whatsapp', name: m.name, category: m.category ?? undefined, locale: m.locale, tags: m.tags,
  meta_category: m.meta_category ?? 'UTILITY', body: m.body ?? '', blocks: m.blocks, blocks_format: 'wa-content',
})

/** storeCatalog as the controller has marked it (template.stores): without what it keeps from the stores, with the templates
 *  it gave them later, once Meta has approved those on the platform's number. */
export async function numberCatalog(tenantId: string): Promise<TemplateSeed[]> {
  if (tenantId === tpl.PLATFORM_TENANT_ID) return storeCatalog(tenantId)
  const marks = await tpl.waStandards(db)
  const stores = new Map(marks.map(m => [m.slug, m.stores]))
  const base = CATALOG.filter(t => t.channel === 'whatsapp' && (stores.has(t.slug) ? stores.get(t.slug) === 'published' : !platformOwn(t)))
  const have = new Set(base.map(qkey))
  return [...base, ...marks.filter(m => m.stores === 'published' && m.approved && m.body && !have.has(qkey(m))).map(seedOf)]
}

export function mapMetaStatus(s: string | undefined | null): string {
  switch ((s ?? '').toUpperCase()) {
    case 'APPROVED': return 'approved'
    case 'REJECTED': return 'rejected'
    case 'PAUSED': case 'LIMIT_EXCEEDED': return 'paused'
    case 'DISABLED': case 'PENDING_DELETION': case 'DELETED': return 'disabled'
    default: return 'pending' // PENDING, IN_APPEAL
  }
}

const rawNameFor = (slug: string, version = 1) => `${slug.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '')}_v${version}`

/** Meta's template definition and the `meta:` ref sends use, for one catalog entry. */
export function buildDefinition(entry: Pick<TemplateSeed, 'slug' | 'body' | 'blocks' | 'meta_category' | 'locale'>, opts: { version?: number; headerHandle?: string } = {}) {
  const blocks = (entry.blocks ?? {}) as WaBlocks
  const plan = planSlots(entry.body, blocks, metaSamples(entry.body, blocks))
  const category = entry.meta_category ?? 'UTILITY'
  const built = awsTemplate(rawNameFor(entry.slug, opts.version), entry.locale ?? 'en', category, plan, opts.headerHandle)
  const headerFormat = (built.definition.components as any[]).find(c => c.type === 'HEADER')?.format as string | undefined
  return {
    name: built.name,
    ref: formatMetaTemplateRef(parseAwsTemplateRef(built.ref)),
    definition: built.definition,
    category,
    headerKind: headerFormat ? (headerFormat.toLowerCase() as 'document' | 'image' | 'video') : null,
  }
}

/** The smallest valid one-page PDF (a header sample Meta reviews). */
export function minimalPdf(): Buffer {
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>',
  ]
  let out = '%PDF-1.4\n'
  const offsets: number[] = []
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n` })
  const xref = out.length
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(out, 'latin1')
}

async function sampleJpeg(): Promise<Buffer> {
  const sharp = (await import('sharp')).default
  return sharp({ create: { width: 400, height: 400, channels: 3, background: '#ffffff' } }).jpeg().toBuffer()
}

async function metaSender(tenantId: string): Promise<TenantSender> {
  const s = await tenantSender(tenantId, 'whatsapp', 'inbox')
  if (!s || s.provider !== 'meta') throw err(409, 'no_meta_sender', 'Connect your WhatsApp number (Meta Cloud API) first')
  return s
}

const rowsOf = (pool: Db) => pool.query<MetaTemplateRow>(`SELECT ${COLS} FROM wa_meta_templates ORDER BY slug, locale`).then(r => r.rows).catch(e => { if (noTable(e)) return []; throw e })

export const listStoreTemplates = async (tenantId: string) => rowsOf((await poolsForTenant(tenantId)).pools.tenant)

async function upsert(pool: Db, r: { slug: string; locale: string; meta_name: string; ref: string | null; category: string; status: string; meta_template_id: string | null; reason: string | null; body: string }) {
  await pool.query(
    `INSERT INTO wa_meta_templates (slug, locale, meta_name, ref, category, status, meta_template_id, reason, body, submitted_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,now(),now())
     ON CONFLICT (slug, locale) DO UPDATE SET meta_name=EXCLUDED.meta_name, ref=EXCLUDED.ref, category=EXCLUDED.category, status=EXCLUDED.status,
       meta_template_id=EXCLUDED.meta_template_id, reason=EXCLUDED.reason, body=EXCLUDED.body, submitted_at=now(), updated_at=now()`,
    [r.slug, r.locale, r.meta_name, r.ref, r.category, r.status, r.meta_template_id, r.reason, r.body])
}

const alreadyExists = (e: any) => /already exist|already .{0,40}content|name.*in use|same name/i.test(String(e?.message ?? ''))
const lang = (locale: string) => locale.replace(/-/g, '_')

// The periodic sync stays well inside Meta's template-creation limit: a batch per run, a failed one again after six hours.
export const AUTO_SUBMIT_BATCH = 20
export const FAILED_RETRY_MS = 6 * 60 * 60_000
// Meta refusing the account (rate limit, dead token), not this template: stop the run and leave no failed row.
const accountRefused = (e: any) => e?.status === 429 || [4, 190, 80007, 80008, 130429].includes(e?.code)
// Every write stamps submitted_at, so the last hour's rows are the last hour's creations (Meta: 100 an hour per account).
const recentSubmissions = (pool: Db) =>
  pool.query<{ n: string }>(`SELECT count(*) AS n FROM wa_meta_templates WHERE submitted_at > now() - interval '1 hour'`)
    .then(r => Number(r.rows[0]?.n) || 0).catch(e => { if (noTable(e)) return 0; throw e })

type Due = { entry: TemplateSeed; row?: MetaTemplateRow }
// Never tried before a retry; what workflows and outreach send before the rest, marketing last.
const urgency = (t: TemplateSeed) => (t.tags?.some(x => x === 'outreach' || x === 'workflows') ? 0 : t.meta_category === 'UTILITY' ? 1 : 2)

function dueEntries(entries: TemplateSeed[], rows: MetaTemplateRow[], auto: boolean, now: number): Due[] {
  const existing = new Map(rows.map(r => [`${r.slug}|${r.locale}`, r]))
  const due = entries
    .map((entry): Due => ({ entry, row: existing.get(`${entry.slug}|${entry.locale ?? 'en'}`) }))
    .filter(({ entry, row }) => {
      if (!row) return true
      if (row.status === 'failed') return !auto || now - new Date(row.submitted_at ?? 0).getTime() >= FAILED_RETRY_MS
      // rejected = Meta keeps the name, so a changed body goes out as the next version (Resync only).
      return !auto && row.status === 'rejected' && row.body !== entry.body
    })
  if (!auto) return due
  return due.sort((a, b) => Number(!!a.row) - Number(!!b.row) || urgency(a.entry) - urgency(b.entry)).slice(0, AUTO_SUBMIT_BATCH)
}

/** Submits every store template it has no row for (or whose rejected/failed row needs another go) to its own WABA,
 *  never more than the hour's budget. `auto` (the periodic sync) takes missing rows and old failed ones only, one batch
 *  at a time. `entries` submits those instead of the catalog (the library queue), at most `limit` of them. */
export async function submitStoreTemplates(tenantId: string, opts: { auto?: boolean; entries?: TemplateSeed[]; limit?: number } = {}) {
  const sender = await metaSender(tenantId)
  const pool = (await poolsForTenant(tenantId)).pools.tenant
  const handles = new Map<string, string>()
  const results: Array<{ slug: string; status: string; reason?: string | null }> = []
  const due = dueEntries(opts.entries ?? await numberCatalog(tenantId), await rowsOf(pool), !!opts.auto, Date.now())
  const budget = due.length ? Math.max(0, HOURLY_LIMIT - await recentSubmissions(pool)) : 0
  for (const { entry, row } of due.slice(0, Math.min(opts.limit ?? due.length, budget))) {
    const locale = entry.locale ?? 'en'
    const version = row?.status === 'rejected' ? (Number(/_v(\d+)$/.exec(row.meta_name)?.[1] ?? 1) + 1) : Number(/_v(\d+)$/.exec(row?.meta_name ?? '')?.[1] ?? 1)
    const base = { slug: entry.slug, locale, body: entry.body }
    try {
      // Meta writes the AUTHENTICATION body itself; only {{1}} (the code) is ours.
      const errors = entry.meta_category === 'AUTHENTICATION' ? [] : validateForMeta(entry.body, entry.blocks as WaBlocks, metaSamples(entry.body, entry.blocks as WaBlocks))
      if (errors.length) throw new Error(errors.join(' '))
      let built = buildDefinition(entry, { version })
      let headerHandle: string | undefined
      if (built.headerKind) {
        const kind = built.headerKind
        headerHandle = handles.get(kind)
        if (!headerHandle) {
          const [bytes, mime, name] = kind === 'document' ? [minimalPdf(), 'application/pdf', 'sample.pdf'] as const : [await sampleJpeg(), 'image/jpeg', 'sample.jpg'] as const
          headerHandle = await meta.uploadTemplateSample(sender, bytes, mime, name)
          handles.set(kind, headerHandle)
        }
        built = buildDefinition(entry, { version, headerHandle })
      }
      try {
        const res = await meta.createTemplate(sender, built.definition)
        await upsert(pool, { ...base, meta_name: built.name, ref: built.ref, category: res.category ?? built.category, status: mapMetaStatus(res.status), meta_template_id: res.id ?? null, reason: null })
        results.push({ slug: entry.slug, status: mapMetaStatus(res.status) })
      } catch (e: any) {
        if (!alreadyExists(e)) throw e
        // The name is already on the WABA (an earlier run, or the owner made it): take its state instead of failing.
        const found = (await meta.listTemplates(sender)).find(t => t.name === built.name && t.language === lang(locale))
        if (!found) throw e
        await upsert(pool, { ...base, meta_name: built.name, ref: built.ref, category: found.category ?? built.category, status: mapMetaStatus(found.status), meta_template_id: found.id, reason: found.rejected_reason && found.rejected_reason !== 'NONE' ? found.rejected_reason : null })
        results.push({ slug: entry.slug, status: mapMetaStatus(found.status) })
      }
    } catch (e: any) {
      if ((opts.auto || opts.entries) && accountRefused(e)) break
      const reason = String(e?.message ?? e).slice(0, 500)
      // The name just tried, so the retry asks for the same version.
      await upsert(pool, { ...base, meta_name: rawNameFor(entry.slug, version), ref: null, category: entry.meta_category ?? 'UTILITY', status: 'failed', meta_template_id: null, reason })
      results.push({ slug: entry.slug, status: 'failed', reason })
    }
  }
  return results
}

/** Refreshes status / reason of every tracked template from the WABA's listing. */
export async function syncStoreTemplates(tenantId: string): Promise<MetaTemplateRow[]> {
  const sender = await metaSender(tenantId)
  const pool = (await poolsForTenant(tenantId)).pools.tenant
  const rows = await rowsOf(pool)
  if (!rows.length) return rows
  const list = await meta.listTemplates(sender)
  for (const r of rows) {
    // A failed row has no send ref: its retry adopts what the WABA holds, ref included.
    if (r.status === 'failed') continue
    const t = list.find(x => (r.meta_template_id && x.id === r.meta_template_id) || (x.name === r.meta_name && x.language === lang(r.locale)))
    if (!t) continue
    // The category too: Meta may move a utility template to marketing, and utility-only sends must see it.
    await pool.query(
      `UPDATE wa_meta_templates SET status=$3, reason=$4, meta_template_id=COALESCE(meta_template_id,$5), category=COALESCE($6,category), checked_at=now(), updated_at=now() WHERE slug=$1 AND locale=$2`,
      [r.slug, r.locale, mapMetaStatus(t.status), t.rejected_reason && t.rejected_reason !== 'NONE' ? t.rejected_reason : null, t.id, t.category ?? null])
  }
  return rowsOf(pool)
}

export const WABA_CAP = { unverified: 250, verified: 6000 }

/** Room left on the WABA by Meta's own numbers, else its verification and the rows tracked here. */
async function wabaRoom(sender: TenantSender, tracked: number) {
  const u = await meta.templateUsage(sender).catch(() => ({ count: null, limit: null }))
  const limit = u.limit ?? ((await meta.businessVerification(sender).catch(() => null)) === 'verified' ? WABA_CAP.verified : WABA_CAP.unverified)
  return limit - (u.count ?? tracked)
}

const qkey = (r: { slug: string; locale?: string | null }) => `${r.slug}|${r.locale ?? 'en'}`
const dequeue = async (pool: Db, done: QueueRow[]) => {
  if (done.length) await pool.query(`DELETE FROM wa_meta_template_queue WHERE slug || '|' || locale = ANY($1::text[])`, [done.map(qkey)])
}

/** Submits library copies the store queued (wa-library.ts), oldest first: a batch per run, inside the hour's budget and the
 *  room left on its WABA after the catalog templates it still lacks. A copy leaves the queue once Meta has it; what does
 *  not fit on the account is marked held, a failed try waits six hours like the catalog's. */
export async function submitLibraryQueue(tenantId: string) {
  const pool = (await poolsForTenant(tenantId)).pools.tenant
  const queue = await queueRows(pool)
  if (!queue.length) return []
  const rows = await rowsOf(pool)
  const byKey = new Map(rows.map(r => [qkey(r), r]))
  const settled = (q: QueueRow) => { const r = byKey.get(qkey(q)); return (!!r && r.status !== 'failed') || !librarySeedFor(q.slug, q.locale) }
  await dequeue(pool, queue.filter(settled))
  const now = Date.now()
  const due = queue.filter(q => !settled(q) && now - new Date(byKey.get(qkey(q))?.submitted_at ?? 0).getTime() >= FAILED_RETRY_MS)
  if (!due.length) return []
  const sender = await metaSender(tenantId)
  const lacking = (await numberCatalog(tenantId)).filter(e => !byKey.has(qkey(e))).length
  const room = Math.max(0, (await wabaRoom(sender, rows.filter(r => r.status !== 'failed').length)) - lacking)
  await pool.query(`UPDATE wa_meta_template_queue SET held = CASE WHEN slug || '|' || locale = ANY($1::text[]) THEN 'account_full' END`, [due.slice(room).map(qkey)])
  const take = due.slice(0, Math.min(AUTO_SUBMIT_BATCH, room))
  if (!take.length) return []
  const results = await submitStoreTemplates(tenantId, { entries: take.map(q => librarySeedFor(q.slug, q.locale)!), limit: take.length })
  const after = new Map((await rowsOf(pool)).map(r => [qkey(r), r.status]))
  await dequeue(pool, take.filter(q => { const s = after.get(qkey(q)); return !!s && s !== 'failed' }))
  return results
}

const headerOf = (blocks: any): 'document' | 'image' | null => {
  const url: string | undefined = blocks?.types?.['twilio/media']?.media?.[0]
  return url ? (/\.pdf(\?|$)/i.test(url) ? 'document' : 'image') : null
}
const sendable = (slug: string, category?: string | null, tags?: string[] | null) =>
  !slug.startsWith('otp/') && !slug.startsWith('outreach/') && !tags?.includes('outreach') && String(category ?? '').toUpperCase() !== 'MARKETING'

/** The WhatsApp templates staff can send from the inbox for the provider that carries the store's WhatsApp. */
export async function inboxTemplates(tenantId: string, audience: 'customer' | 'ecom' | 'inbox' | 'team' = 'customer'): Promise<{ provider: string; templates: TemplateOption[] }> {
  const sender = await tenantSender(tenantId, 'whatsapp', audience).catch(() => null)
  const provider = sender?.provider ?? (await messagingProvider(tenantId, 'whatsapp'))
  const bySlug = new Map(CATALOG.filter(t => t.channel === 'whatsapp').map(t => [t.slug, t]))
  // The platform's own numbers also offer the templates kept from the stores.
  const every = tenantId === tpl.PLATFORM_TENANT_ID && (audience === 'ecom' || audience === 'team')
  if (provider === 'meta') {
    const marks = new Map((await tpl.waStandards(db)).map(m => [m.slug, m]))
    // One option per slug: a library template has a row per language; its approved English copy speaks for it.
    const rank = (r: MetaTemplateRow) => Number(r.status !== 'approved') * 2 + Number(r.locale !== 'en')
    const best = new Map<string, MetaTemplateRow>()
    for (const r of await listStoreTemplates(tenantId)) { const b = best.get(r.slug); if (!b || rank(r) < rank(b)) best.set(r.slug, r) }
    const templates = [...best.values()].flatMap((r): TemplateOption[] => {
      const mark = marks.get(r.slug)
      if (!every && mark && mark.stores !== 'published' && !isLibrarySlug(r.slug)) return []
      const c = bySlug.get(r.slug) ?? librarySeedFor(r.slug, 'en') ?? (mark?.body ? seedOf(mark) : null)
      if (!c || !sendable(r.slug, r.category ?? c.meta_category, c.tags)) return []
      return [{ slug: r.slug, name: c.name, body: r.body ?? c.body, variables: placeholders(r.body ?? c.body), category: r.category ?? c.meta_category ?? 'UTILITY', header: headerOf(c.blocks), approved: r.status === 'approved' }]
    })
    return { provider, templates }
  }
  const wp: tpl.WaProvider = provider === 'aws' ? 'aws' : 'twilio'
  const pools = (await poolsForTenant(tenantId)).pools
  const list = await tpl.listTemplatesWithDefaults(pools, tenantId, 'whatsapp', 'store', { withBody: true, every })
  const templates = list
    .filter(r => r.body && String(r.category ?? '') === 'transactional' && sendable(r.slug, bySlug.get(r.slug)?.meta_category, r.tags))
    .map((r): TemplateOption => ({
      slug: r.slug, name: r.name, body: r.body, variables: placeholders(r.body), category: bySlug.get(r.slug)?.meta_category ?? 'UTILITY',
      header: headerOf(bySlug.get(r.slug)?.blocks), approved: tpl.approvedOn(r, wp),
    }))
  return { provider, templates }
}

/** Every 10 minutes, for each store with a Meta number: refresh the tracked templates (best effort; the webhook also reports
 *  changes), then submit catalog ones its WABA does not have yet. Returns its stop. */
export function startMetaTemplateSync(log: (m: string) => void, scope: ServiceScope) {
  const every = Number(process.env.WA_APPROVAL_SYNC_MS || 10 * 60_000)
  if (!every) return
  let stopped = false
  const run = trackWork(onlyLeader(async () => {
    try {
      // One pod per store: the platform's skip stores that run their own, or two would submit the same templates.
      const w = scopeSql(scope, 'tenant_messaging_senders.tenant_id', 1)
      const ids = (await db.query<{ tenant_id: string }>(`SELECT DISTINCT tenant_id FROM tenant_messaging_senders WHERE provider='meta' AND channel='whatsapp' AND status='active' AND ${w.sql}`, w.params)).rows
        .map(r => r.tenant_id)
      for (const id of ids) {
        if (stopped) return
        try {
          await syncStoreTemplates(id)
          // The catalog first (the store's own sends need it), then what it queued from the library.
          const sent = [...await submitStoreTemplates(id, { auto: true }), ...await submitLibraryQueue(id)]
          if (sent.length) log(`meta templates ${id}: submitted ${sent.length}, ${sent.filter(s => s.status === 'failed').length} failed`)
        } catch (e: any) { log(`meta template sync ${id}: ${e?.message}`) }
      }
      if (ids.length) log(`meta template sync: ${ids.length} store(s)`)
    } catch (e: any) { log(`meta template sync failed: ${e?.message}`) }
  }))
  const first = setTimeout(run, 20_000)
  const timer = setInterval(run, every)
  timer.unref()
  return () => { stopped = true; clearTimeout(first); clearInterval(timer) }
}
