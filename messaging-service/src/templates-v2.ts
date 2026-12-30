import type pg from 'pg'
import { tokenKeys, withStoreCurrency } from './render.js'

// Three-level model: template_family → template → template_variant → template_version.
// Pool is injected by the caller (control-plane pool today, per-tenant pool tomorrow — see
// infra/shared/tenancy/pools.ts tenantPool()). tenant_id scopes rows until each tenant moves to its own DB.
//
// Standard templates: store-space rows under PLATFORM_TENANT_ID (flagship_only = false) live in the flagship
// (control-plane) DB and are read-only for every store; only the controller's master edits them. A store's own
// rows live in its own DB; a store row with a standard's slug+channel is ignored (the standard wins). The flagship's
// own templates are rows under PLATFORM_TENANT_ID with flagship_only = true. The 'api' space keeps the old order
// (tenant row shadows the platform default). flagship_only exists only where the DDL ran: read it on the flagship DB only.
// See listTemplatesWithDefaults/findBySlugWithDefaults.
//
// The controller marks which standards the stores get (template.stores, flagship DB only): a published one is listed and
// sent by every store; a withdrawn one is gone from their lists while what already sends it by slug goes on; a private
// one does not exist for them. The platform's own sends and the controller's pickers use all three.

export const PLATFORM_TENANT_ID = '00000000-0000-0000-0000-000000000000'

type Executor = pg.Pool | pg.PoolClient
export type Pools = { tenant: Executor; platform: Executor }
const rows = async <T extends pg.QueryResultRow = any>(e: Executor, text: string, params?: unknown[]) =>
  (await e.query<T>(text, params)).rows
const first = async <T extends pg.QueryResultRow = any>(e: Executor, text: string, params?: unknown[]) =>
  (await e.query<T>(text, params)).rows[0] as T | undefined

export interface FamilyRow {
  id: string; tenant_id: string; slug: string; name: string
  space?: string; flagship_only?: boolean
  category: string | null; description: string | null; tags: string[]
  created_by: string | null; created_at: string; updated_at: string
}
export type StoresState = 'published' | 'withdrawn' | 'private'
export interface TemplateRow {
  id: string; family_id: string; tenant_id: string; channel: string
  current_variant_id: string | null; status: string
  stores?: StoresState
  /** When the controller first gave a private one to the stores: a store's older template of that slug stays its own. */
  published_at?: string | null
  created_at: string; updated_at: string
}
export interface DltRow { dlt_template_id: string; dlt_header: string; dlt_route: string }
export interface VariantRow {
  id: string; template_id: string; tenant_id: string; locale: string
  current_version_id: string | null; provider_ref: string | null
  /** AWS End User Messaging's live ref and approval (provider_ref/approval_* are Twilio's). */
  aws_ref?: string | null
  aws_approval_status?: string; aws_approval_raw_status?: string | null
  aws_approval_reason?: string | null; aws_approval_submitted_at?: string | null
  aws_approval_approved_at?: string | null; aws_approval_checked_at?: string | null
  /** SMS: India DLT row (sms_dlt_template) with the store's default header; loaded by findBySlug/findById. */
  dlt?: DltRow | null
  meta_category: string | null; media_type: string | null
  approval_status: string; approval_raw_status: string | null
  approval_reason: string | null; approval_submitted_at: string | null
  approval_approved_at: string | null; approval_checked_at: string | null
  created_at: string; updated_at: string
}
export interface VersionRow {
  id: string; variant_id: string; version: number
  subject: string | null; preheader: string | null; body: string; blocks: any; blocks_format: string | null
  variables: string[]; provider_ref: string | null; aws_ref?: string | null; note: string | null; layout: 'store' | 'none'
  created_by: string | null; created_at: string
}
export type WaProvider = 'twilio' | 'aws'

/** The live (approved) ref a WhatsApp send uses on this provider, or null when it has none there. */
export const refFor = (v: Pick<VariantRow, 'provider_ref' | 'aws_ref'> | null | undefined, p: WaProvider) =>
  (p === 'aws' ? v?.aws_ref : v?.provider_ref) ?? null
/** Approved on this provider: Meta said yes there and a live ref is set. */
export const approvedOn = (v: Partial<VariantRow> | null | undefined, p: WaProvider) =>
  !!refFor(v as VariantRow, p) && (p === 'aws' ? v?.aws_approval_status : v?.approval_status) === 'approved'

export interface FullTemplate {
  family: FamilyRow; template: TemplateRow; variant: VariantRow; version: VersionRow | null
}

// A tenant can run a store and the Messaging API; each keeps its own template copies ('space').
export type Space = 'store' | 'api'

export const listFamilies = (e: Executor, tenantId: string, channel?: string, category?: string, space: Space = 'store') =>
  rows(e,
    `SELECT f.*, COALESCE(array_agg(t.channel ORDER BY t.channel) FILTER (WHERE t.id IS NOT NULL), '{}') AS channels
       FROM template_family f
       LEFT JOIN template t ON t.family_id=f.id AND ($2::text IS NULL OR t.channel=$2)
      WHERE f.tenant_id=$1 AND f.space=$4 AND ($3::text IS NULL OR f.category=$3)
      GROUP BY f.id
      ORDER BY f.name`,
    [tenantId, channel ?? null, category ?? null, space])

// flagship: 'exclude' drops the flagship's own rows, 'include' returns them flagged; only for queries on the flagship DB.
export const listTemplates = (e: Executor, tenantId: string, channel?: string, space: Space = 'store', withBody = false, flagship?: 'exclude' | 'include') =>
  rows(e,
    `SELECT t.id, t.family_id, t.channel, t.status, t.current_variant_id, t.tenant_id,
            f.slug, f.name, f.category, f.tags${flagship === 'include' ? ', f.flagship_only' : ''}${flagship ? ', t.stores, t.published_at' : ''},
            v.id AS variant_id, v.locale, v.provider_ref, v.approval_status, v.aws_ref, v.aws_approval_status, v.review_status, v.review_note, v.meta_category,
            ver.version AS current_version, ver.subject, ver.preheader,
            CASE WHEN $4 THEN ver.body END AS body, CASE WHEN $4 THEN ver.layout END AS layout
       FROM template t
       JOIN template_family f ON f.id=t.family_id
       LEFT JOIN template_variant v ON v.id=t.current_variant_id
       LEFT JOIN template_version ver ON ver.id=v.current_version_id
      WHERE t.tenant_id=$1 AND f.space=$3 AND t.status <> 'archived' AND ($2::text IS NULL OR t.channel=$2)${flagship === 'exclude' ? ' AND f.flagship_only=false' : ''}
      ORDER BY f.name, t.channel`,
    [tenantId, channel ?? null, space, withBody])

// Standards (flagship pool) + the tenant's own rows (tenant pool). A tenant DB that lacks the template tables yet
// (42P01) just yields no own rows. master = the controller listing the standards only.
const noTable = (e: any) => e?.code === '42P01'
// opts.tag keeps the templates shown on a page ('page:order'); in the api space a tenant copy saved before tags
// existed inherits its default's tags. opts.every (flagship): the controller's pickers, standards kept from the stores too.
export async function listTemplatesWithDefaults(p: Pools, tenantId: string, channel?: string, space: Space = 'store', opts: { tag?: string; withBody?: boolean; master?: boolean; every?: boolean } = {}) {
  const tagged = (list: any[]) => (opts.tag ? list.filter(r => (r.tags ?? []).includes(opts.tag)) : list)
  const byName = (list: any[]) => list.sort((a, b) => a.name.localeCompare(b.name) || a.channel.localeCompare(b.channel))
  if (tenantId === PLATFORM_TENANT_ID) {
    if (space !== 'store') {
      const own = await listTemplates(p.tenant, tenantId, channel, space, opts.withBody).catch(e => { if (noTable(e)) return []; throw e })
      return tagged(own.map(r => ({ ...r, source: 'platform', standard: false })))
    }
    if (opts.master) return tagged((await listTemplates(p.tenant, tenantId, channel, space, opts.withBody, 'exclude')).map(r => ({ ...unmarked(r), in_stores: r.stores === 'published', source: 'platform', standard: true })))
    const all = (await listTemplates(p.tenant, tenantId, channel, space, opts.withBody, 'include')).filter(r => opts.every || r.flagship_only || r.stores === 'published')
    return tagged(all.map(r => (r.flagship_only ? { ...unmarked(r), source: 'tenant', standard: false } : { ...unmarked(r), source: 'platform', standard: true })))
  }
  const own = await listTemplates(p.tenant, tenantId, channel, space, opts.withBody).catch(e => { if (noTable(e)) return []; throw e })
  const defaults = (await listTemplates(p.platform, PLATFORM_TENANT_ID, channel, 'store', opts.withBody, 'exclude')).filter(r => r.stores !== 'private')
  const key = (r: any) => `${r.slug}|${r.channel}`
  const byKey = new Map(defaults.map(r => [key(r), r]))
  // Store space: a standard hides the store's row of its slug, unless the row is older than the day the standard was given out.
  const mine = space === 'store' ? own.filter(r => !byKey.has(key(r)) || byKey.get(key(r))!.published_at) : own
  const seen = new Set(mine.map(key))
  return tagged(byName([
    ...mine.map(r => ({ ...r, ...(space === 'store' || r.tags?.length ? {} : { tags: byKey.get(key(r))?.tags ?? [] }), source: 'tenant', standard: false })),
    ...defaults.filter(r => r.stores === 'published' && !seen.has(key(r))).map(r => ({ ...unmarked(r), source: 'platform', standard: space === 'store' })),
  ]))
}
const unmarked = ({ stores: _s, published_at: _p, ...r }: any) => r

/** A standard as a store may use it: null for one it was never given. */
export const given = <T extends FullTemplate>(t: T | null) => (t?.template.stores === 'private' ? null : t)

// Store space: the standard first, else the store's own (its own first where it is older than a standard given out later).
// Api space: the tenant copy first, else the platform default. Never a flagship-only row for anyone but the flagship
// itself (master: standards only), never a private standard for a store.
export async function findBySlugWithDefaults(p: Pools, tenantId: string, channel: string, slug: string, locale = 'en', space: Space = 'store', opts: { master?: boolean } = {}): Promise<FullTemplate | null> {
  if (tenantId === PLATFORM_TENANT_ID)
    return findBySlug(p.tenant, tenantId, channel, slug, locale, space, !!opts.master && space === 'store').catch(e => { if (noTable(e)) return null; throw e })
  const own = () => findBySlug(p.tenant, tenantId, channel, slug, locale, space).catch(e => { if (noTable(e)) return null; throw e })
  if (space !== 'store') return (await own()) ?? findPlatformBySlug(p, channel, slug, locale)
  const std = await findPlatformBySlug(p, channel, slug, locale)
  return !std || std.template.published_at ? (await own()) ?? std : std
}

/** Whether this slug+channel is a standard template (flagship DB), i.e. read-only for stores and the flagship's own admin.
 *  own: asked about a template the store already has; a standard given out later under its slug does not take it over. */
export async function isStandard(p: Pools, channel: string, slug: string, own = false): Promise<boolean> {
  return !!(await first(p.platform,
    `SELECT 1 FROM template_family f JOIN template t ON t.family_id=f.id
      WHERE f.tenant_id=$1 AND f.space='store' AND f.flagship_only=false AND f.slug=$2 AND t.channel=$3 AND t.status <> 'archived'
        AND t.stores <> 'private'${own ? ' AND t.published_at IS NULL' : ''}`,
    [PLATFORM_TENANT_ID, slug, channel]))
}

/** The controller's mark. Taking a published one back only hides it: what stores already send with it goes on. */
export const setInStores = (e: Executor, templateId: string, on: boolean) =>
  first<{ stores: StoresState }>(e,
    `UPDATE template SET stores = CASE WHEN $2::boolean THEN 'published' WHEN stores = 'private' THEN 'private' ELSE 'withdrawn' END,
            published_at = CASE WHEN $2::boolean AND stores = 'private' THEN now() ELSE published_at END, updated_at = now()
      WHERE id=$1 AND tenant_id=$3 RETURNING stores`, [templateId, on, PLATFORM_TENANT_ID])

export interface WaStandard {
  slug: string; name: string; category: string | null; tags: string[]; stores: StoresState; published_at: string | null
  locale: string; meta_category: 'MARKETING' | 'UTILITY' | 'AUTHENTICATION' | null; approved: boolean
  /** Only of one given to the stores later: the catalog has the others. */
  body: string | null; blocks: any
}
/** Every WhatsApp standard with its mark, one row per language. */
export const waStandards = (e: Executor) =>
  rows<WaStandard>(e,
    `SELECT f.slug, f.name, f.category, f.tags, t.stores, t.published_at, v.locale, v.meta_category,
            'approved' IN (v.approval_status, v.aws_approval_status) AS approved,
            CASE WHEN t.published_at IS NOT NULL THEN ver.body END AS body, CASE WHEN t.published_at IS NOT NULL THEN ver.blocks END AS blocks
       FROM template t JOIN template_family f ON f.id=t.family_id
       JOIN template_variant v ON v.template_id=t.id JOIN template_version ver ON ver.id=v.current_version_id
      WHERE f.tenant_id=$1 AND f.space='store' AND f.flagship_only=false AND t.channel='whatsapp' AND t.status <> 'archived'`, [PLATFORM_TENANT_ID])

/** The flagship's family row for a slug (store space), if any: a new template must not collide with it. */
export const flagshipFamily = (p: Pools, slug: string) =>
  first<{ id: string; flagship_only: boolean; tags: string[] | null }>(p.platform,
    `SELECT id, flagship_only, tags FROM template_family WHERE tenant_id=$1 AND space='store' AND slug=$2`, [PLATFORM_TENANT_ID, slug])

// Platform default only (skip tenant override). Used by "Reset to platform default" to show the
// baseline body alongside the tenant copy — the diff dialog gates the overwrite.
export const findPlatformBySlug = async (p: Pools, channel: string, slug: string, locale = 'en') =>
  given(await findBySlug(p.platform, PLATFORM_TENANT_ID, channel, slug, locale, 'store', true))

/** Body/subject of the version Meta approved (the one the live ref of that provider points at). */
export const liveVersion = (e: Executor, variantId: string, providerRef: string, provider: WaProvider = 'twilio') =>
  first<VersionRow>(e, `SELECT * FROM template_version WHERE variant_id=$1 AND ${provider === 'aws' ? 'aws_ref' : 'provider_ref'}=$2 ORDER BY version DESC LIMIT 1`, [variantId, providerRef])

/** The variant's India DLT row; a non-promotional one's header falls back to the tenant's sms_dlt default (a service header). A DB without the tables has none. */
export async function loadDlt(e: Executor, variantId: string, tenantId: string): Promise<DltRow | null> {
  const r = await first<DltRow & { default_header: string | null }>(e,
    `SELECT t.dlt_template_id, t.dlt_header, t.dlt_route, d.default_header
       FROM sms_dlt_template t LEFT JOIN sms_dlt d ON d.tenant_id=$2::uuid WHERE t.variant_id=$1`, [variantId, tenantId]).catch(err => { if (noTable(err)) return undefined; throw err })
  return r ? { dlt_template_id: r.dlt_template_id, dlt_header: r.dlt_header || (r.dlt_route === 'promotional' ? '' : r.default_header) || '', dlt_route: r.dlt_route } : null
}

const PROMO_CATEGORIES = ['marketing', 'promotional', 'campaign']
async function saveDlt(c: Executor, variantId: string, category: string | null, i: UpsertInput) {
  const id = i.dlt_template_id?.trim()
  if (!id) { await c.query(`DELETE FROM sms_dlt_template WHERE variant_id=$1`, [variantId]); return }
  const route = i.dlt_route ?? (PROMO_CATEGORIES.includes((category ?? '').toLowerCase()) ? 'promotional' : 'transactional')
  await c.query(
    `INSERT INTO sms_dlt_template (variant_id, dlt_template_id, dlt_header, dlt_route)
     VALUES ($1,$2,COALESCE($3,''),$4)
     ON CONFLICT (variant_id) DO UPDATE SET dlt_template_id=EXCLUDED.dlt_template_id,
       dlt_header=COALESCE($3, sms_dlt_template.dlt_header),
       dlt_route=CASE WHEN $5::boolean THEN EXCLUDED.dlt_route ELSE sms_dlt_template.dlt_route END`,
    [variantId, id, i.dlt_header ?? null, route, i.dlt_route !== undefined])
}

// excludeFlagship: skip the flagship's own families (a query on the flagship DB only).
export async function findBySlug(e: Executor, tenantId: string, channel: string, slug: string, locale = 'en', space: Space = 'store', excludeFlagship = false): Promise<FullTemplate | null> {
  const family = await first<FamilyRow>(e, `SELECT * FROM template_family WHERE tenant_id=$1 AND slug=$2 AND space=$3${excludeFlagship ? ' AND flagship_only=false' : ''}`, [tenantId, slug, space])
  if (!family) return null
  const template = await first<TemplateRow>(e, `SELECT * FROM template WHERE family_id=$1 AND channel=$2 AND status <> 'archived'`, [family.id, channel])
  if (!template) return null
  let variant = await first<VariantRow>(e, `SELECT * FROM template_variant WHERE template_id=$1 AND locale=$2`, [template.id, locale])
  if (!variant && template.current_variant_id)
    variant = await first<VariantRow>(e, `SELECT * FROM template_variant WHERE id=$1`, [template.current_variant_id])
  if (!variant) return null
  const version = variant.current_version_id
    ? (await first<VersionRow>(e, `SELECT * FROM template_version WHERE id=$1`, [variant.current_version_id])) ?? null
    : null
  variant.dlt = await loadDlt(e, variant.id, tenantId)
  return { family, template, variant, version }
}

export async function findById(e: Executor, tenantId: string, templateId: string, space: Space = 'store'): Promise<FullTemplate | null> {
  const template = await first<TemplateRow>(e, `SELECT * FROM template WHERE id=$1 AND tenant_id=$2`, [templateId, tenantId])
  if (!template) return null
  const family = await first<FamilyRow>(e, `SELECT * FROM template_family WHERE id=$1 AND space=$2`, [template.family_id, space])
  if (!family) return null
  const variant = template.current_variant_id
    ? await first<VariantRow>(e, `SELECT * FROM template_variant WHERE id=$1`, [template.current_variant_id])
    : await first<VariantRow>(e, `SELECT * FROM template_variant WHERE template_id=$1 ORDER BY created_at LIMIT 1`, [template.id])
  if (!variant) return { family, template, variant: null as any, version: null }
  const version = variant.current_version_id
    ? (await first<VersionRow>(e, `SELECT * FROM template_version WHERE id=$1`, [variant.current_version_id])) ?? null
    : null
  variant.dlt = await loadDlt(e, variant.id, tenantId)
  return { family, template, variant, version }
}

export const listVersions = (e: Executor, variantId: string) =>
  rows<VersionRow>(e, `SELECT * FROM template_version WHERE variant_id=$1 ORDER BY version DESC`, [variantId])

export interface UpsertInput {
  slug: string
  channel: 'email' | 'sms' | 'whatsapp'
  name: string
  category?: string
  description?: string
  locale?: string
  subject?: string
  /** Email: the line inbox previews show after the subject. Not given → keep the current one. */
  preheader?: string | null
  body: string
  blocks?: any
  blocks_format?: 'tiptap' | 'tiptap-html' | 'email-blocks' | 'maily' | 'mjml' | 'wa-content' | 'sms-text'
  meta_category?: 'MARKETING' | 'UTILITY' | 'AUTHENTICATION'
  media_type?: 'image' | 'video' | 'document'
  provider_ref?: string
  /** SMS: India DLT content template id, stored in sms_dlt_template. Not given → keep; empty → remove. */
  dlt_template_id?: string | null
  dlt_header?: string
  dlt_route?: 'promotional' | 'transactional' | 'service' | 'otp'
  note?: string
  createdBy?: string
  publish?: boolean
  /** Email: 'store' wraps the body in the store's email layout; 'none' sends the HTML as written. */
  layout?: 'store' | 'none'
  /** Pages/scenarios the template is offered on ('page:order', 'scenario:order.delay_processing'). Not given → keep. */
  tags?: string[]
}

// opts (flagship DB callers only): the flag a new family and the mark a new template are created with; existing ones keep
// theirs, a deleted one made again starts over. No opts.stores: the column's default, every store has it.
export async function upsertTemplate(pool: pg.Pool, tenantId: string, i: UpsertInput, space: Space = 'store', opts: { flagshipOnly?: boolean; stores?: StoresState } = {}): Promise<FullTemplate> {
  const c = await pool.connect()
  try {
    await c.query('BEGIN')
    const family = (await c.query<FamilyRow>(
      `INSERT INTO template_family (tenant_id, slug, name, category, description, space, tags${opts.flagshipOnly === undefined ? '' : ', flagship_only'})
       VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7::text[], '{}')${opts.flagshipOnly === undefined ? '' : ',$8'})
       ON CONFLICT (tenant_id, space, slug) DO UPDATE SET name=EXCLUDED.name,
         category=COALESCE(EXCLUDED.category, template_family.category),
         description=COALESCE(EXCLUDED.description, template_family.description),
         tags=CASE WHEN $7::text[] IS NULL THEN template_family.tags ELSE EXCLUDED.tags END,
         updated_at=now()
       RETURNING *`,
      [tenantId, i.slug, i.name, i.category ?? null, i.description ?? null, space, i.tags ?? null, ...(opts.flagshipOnly === undefined ? [] : [opts.flagshipOnly])])).rows[0]

    const template = (await c.query<TemplateRow>(
      opts.stores
        ? `INSERT INTO template (family_id, tenant_id, channel, status, stores, published_at)
           VALUES ($1,$2,$3,'active',$4::text,CASE WHEN $4::text='published' THEN now() END)
           ON CONFLICT (family_id, channel) DO UPDATE SET status='active', updated_at=now(),
             stores=CASE WHEN template.status='archived' THEN EXCLUDED.stores ELSE template.stores END,
             published_at=CASE WHEN template.status='archived' THEN EXCLUDED.published_at ELSE template.published_at END
           RETURNING *`
        : `INSERT INTO template (family_id, tenant_id, channel, status)
           VALUES ($1,$2,$3,'active')
           ON CONFLICT (family_id, channel) DO UPDATE SET status='active', updated_at=now()
           RETURNING *`,
      [family.id, tenantId, i.channel, ...(opts.stores ? [opts.stores] : [])])).rows[0]

    const locale = i.locale ?? 'en'
    // Media-type immutability: once a variant is approved, Meta locks the header
    // media type (image|video|document). We allow URL swaps of the same type but
    // reject a type change outright.
    const existingVariant = await first<VariantRow>(c,
      `SELECT * FROM template_variant WHERE template_id=$1 AND locale=$2`, [template.id, locale])
    if (existingVariant && existingVariant.approval_status === 'approved'
        && i.media_type && existingVariant.media_type && existingVariant.media_type !== i.media_type) {
      throw Object.assign(new Error(
        `media_type is immutable after approval (locked to '${existingVariant.media_type}', got '${i.media_type}')`),
        { status: 409, code: 'media_type_locked' })
    }
    const variant = (await c.query<VariantRow>(
      `INSERT INTO template_variant (template_id, tenant_id, locale, provider_ref, meta_category, media_type)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (template_id, locale) DO UPDATE SET
         provider_ref=COALESCE(EXCLUDED.provider_ref, template_variant.provider_ref),
         meta_category=COALESCE(EXCLUDED.meta_category, template_variant.meta_category),
         media_type=COALESCE(EXCLUDED.media_type, template_variant.media_type),
         updated_at=now()
       RETURNING *`,
      [template.id, tenantId, locale, i.provider_ref ?? null, i.meta_category ?? null, i.media_type ?? null])).rows[0]

    const maxV = (await c.query<{ max: number }>(
      `SELECT COALESCE(MAX(version),0) AS max FROM template_version WHERE variant_id=$1`,
      [variant.id])).rows[0].max
    const version = (maxV ?? 0) + 1
    const variables = [...new Set([
      ...tokenKeys(i.subject ?? ''),
      ...tokenKeys(i.body),
      ...tokenKeys(JSON.stringify(i.blocks ?? {})),
    ])]
    const ver = (await c.query<VersionRow>(
      `INSERT INTO template_version
         (variant_id, version, subject, body, blocks, blocks_format, variables, provider_ref, note, created_by, layout, preheader)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,
         -- Not given → keep the current version's layout and preheader.
         COALESCE($11, (SELECT layout FROM template_version WHERE id=$12), 'store'),
         CASE WHEN $13::boolean THEN $14 ELSE (SELECT preheader FROM template_version WHERE id=$12) END)
       RETURNING *`,
      // JSON-encode: a raw HTML string (or an array) is not valid jsonb input as-is.
      [variant.id, version, i.subject ?? null, i.body, i.blocks == null ? null : JSON.stringify(i.blocks),
       i.blocks_format ?? defaultBlocksFormat(i.channel), variables, i.provider_ref ?? null,
       i.note ?? null, i.createdBy ?? null, i.layout ?? null, variant.current_version_id ?? null,
       i.preheader !== undefined, i.preheader || null])).rows[0]

    if (i.publish !== false) {
      await c.query(`UPDATE template_variant SET current_version_id=$2, updated_at=now() WHERE id=$1`, [variant.id, ver.id])
      variant.current_version_id = ver.id
      if (!template.current_variant_id) {
        await c.query(`UPDATE template SET current_variant_id=$2, status='active', updated_at=now() WHERE id=$1`, [template.id, variant.id])
        template.current_variant_id = variant.id
      }
    }
    if (i.channel === 'sms' && i.dlt_template_id !== undefined) await saveDlt(c, variant.id, family.category ?? i.category ?? null, i)
    if (i.channel === 'sms') variant.dlt = await loadDlt(c, variant.id, tenantId)
    await c.query('COMMIT')
    return { family, template, variant, version: ver }
  } catch (e) {
    await c.query('ROLLBACK'); throw e
  } finally {
    c.release()
  }
}

export async function publishVersion(e: Executor, tenantId: string, variantId: string, versionId: string, space: Space = 'store') {
  const r = await e.query(
    `UPDATE template_variant SET current_version_id=$2, updated_at=now()
      WHERE id=$1 AND tenant_id=$3
        AND EXISTS (SELECT 1 FROM template_version WHERE id=$2 AND variant_id=$1)
        AND EXISTS (SELECT 1 FROM template t JOIN template_family f ON f.id=t.family_id WHERE t.id=template_variant.template_id AND f.space=$4)`,
    [variantId, versionId, tenantId, space])
  return (r.rowCount ?? 0) > 0
}

export async function archiveTemplate(e: Executor, tenantId: string, templateId: string, space: Space = 'store') {
  const r = await e.query(
    `UPDATE template SET status='archived', updated_at=now() WHERE id=$1 AND tenant_id=$2
        AND EXISTS (SELECT 1 FROM template_family f WHERE f.id=template.family_id AND f.space=$3)`,
    [templateId, tenantId, space])
  return (r.rowCount ?? 0) > 0
}

export async function setApprovalStatus(e: Executor, variantId: string, patch: {
  status: string; raw?: string | null; reason?: string | null; submittedAt?: Date | null; approvedAt?: Date | null
}, provider: WaProvider = 'twilio') {
  const c = provider === 'aws' ? 'aws_approval' : 'approval'
  await e.query(
    `UPDATE template_variant SET
       ${c}_status=$2,
       ${c}_raw_status=COALESCE($3, ${c}_raw_status),
       ${c}_reason=COALESCE($4, ${c}_reason),
       ${c}_submitted_at=COALESCE($5, ${c}_submitted_at),
       ${c}_approved_at=COALESCE($6, ${c}_approved_at),
       ${c}_checked_at=now(),
       updated_at=now()
     WHERE id=$1`,
    [variantId, patch.status, patch.raw ?? null, patch.reason ?? null, patch.submittedAt ?? null, patch.approvedAt ?? null])
}

function defaultBlocksFormat(channel: 'email' | 'sms' | 'whatsapp') {
  return channel === 'email' ? 'maily' : channel === 'whatsapp' ? 'wa-content' : 'sms-text'
}

/** A list or version row as a store in `currency` reads it: its own sign before each amount (render.ts). */
export const inCurrency = <R extends { subject?: string | null; preheader?: string | null; body?: string | null }>(r: R, currency?: string | null): R =>
  ({ ...r, subject: withStoreCurrency(r.subject, currency), preheader: withStoreCurrency(r.preheader, currency), body: withStoreCurrency(r.body, currency) })

const isStandardRow = (t: FullTemplate) => t.family.tenant_id === PLATFORM_TENANT_ID && (t.family.space ?? 'store') === 'store' && !t.family.flagship_only

export const toApi = (t: FullTemplate, currency?: string | null) => ({
  id: t.template.id,
  family_id: t.family.id,
  slug: t.family.slug,
  name: t.family.name,
  category: t.family.category,
  description: t.family.description,
  tags: t.family.tags ?? [],
  // A standard: a store-space flagship-DB family that is not the flagship's own. Read-only for everyone but the master.
  standard: isStandardRow(t),
  /** A standard every store gets; false = the controller keeps it. Absent on every other template. */
  in_stores: isStandardRow(t) ? t.template.stores === 'published' : undefined,
  channel: t.template.channel,
  status: t.template.status,
  locale: t.variant?.locale,
  provider_ref: t.variant?.provider_ref,
  aws_ref: t.variant?.aws_ref ?? null,
  dlt_template_id: t.variant?.dlt?.dlt_template_id ?? null,
  dlt_header: t.variant?.dlt?.dlt_header ?? null,
  dlt_route: t.variant?.dlt?.dlt_route ?? null,
  approval_status: t.variant?.approval_status,
  approval_reason: t.variant?.approval_reason,
  aws_approval_status: t.variant?.aws_approval_status ?? 'unsubmitted',
  aws_approval_reason: t.variant?.aws_approval_reason ?? null,
  // Saved edit not yet submitted: customers keep receiving the approved (live) version.
  needs_resubmission: t.template.channel === 'whatsapp' && !!t.version
    && ((!!t.variant?.provider_ref && !t.version.provider_ref) || (!!t.variant?.aws_ref && !t.version.aws_ref)),
  meta_category: t.variant?.meta_category,
  media_type: t.variant?.media_type,
  // Jeffi's review (API customers): 'pending' → sends keep using approved_version_id.
  review_status: (t.variant as any)?.review_status ?? 'approved',
  review_note: (t.variant as any)?.review_note ?? null,
  approved_version_id: (t.variant as any)?.approved_version_id ?? null,
  current_version: t.version ? {
    id: t.version.id,
    version: t.version.version,
    subject: withStoreCurrency(t.version.subject, currency),
    preheader: withStoreCurrency(t.version.preheader ?? null, currency),
    body: withStoreCurrency(t.version.body, currency),
    blocks: t.version.blocks,
    blocks_format: t.version.blocks_format,
    variables: t.version.variables,
    layout: t.version.layout ?? 'store',
    created_at: new Date(t.version.created_at).toISOString(),
  } : null,
})
