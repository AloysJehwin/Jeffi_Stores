import 'server-only'
import { randomBytes } from 'node:crypto'
import { asLocale } from '@jeffi/i18n'
import { afterResponse } from '@/lib/shared/after-response'
import { trustedMediaUrl } from '@/lib/shared/trusted-media'
import type { StoreRegion } from '@/lib/region'
import type { SampleCatalog } from '@/lib/site/data/types'
import { controlPlanePool } from '@/lib/tenant-registry'
import type { ShopTrade } from '@controller/lib/outreach/shops/model'
import { intlSignupsEnabled } from '@controller/lib/region/intl-signups'
import { normalCountry, signupAccess } from '@controller/lib/region/signup-countries'
import { signupRegion } from '@controller/lib/region/tenant-region'
import { ownProductsOf, previewCatalog } from './catalog'
import { pickLook } from './look'
import {
  NAME_MAX, PREVIEW_DAYS, PREVIEW_KEEP_DAYS, PREVIEW_TOKEN, PREVIEWS_PAGE_SIZE,
  type PreviewInput, type PreviewList, type PreviewLook, type PreviewProduct, type PreviewRow, type PreviewState, type StorePreview,
} from './model'
import { fillPictures, withKnownPictures } from './pictures'
import { saidNo, wantsNone } from './refusal'

// The previews (store_previews). Making one contacts nobody: whoever sends the link asks the contact rules first.

export type PreviewFault = 'name' | 'country' | 'removed'
const STATUS: Record<PreviewFault, number> = { name: 400, country: 409, removed: 409 }

export class PreviewError extends Error {
  status: number
  constructor(public code: PreviewFault) {
    super(`Store preview refused (${code})`)
    this.name = 'PreviewError'
    this.status = STATUS[code]
  }
}

const iso = (d: unknown) => (d == null ? null : new Date(d as string).toISOString())
const oneLine = (v: string | null | undefined, max: number) => (v ?? '').replace(/\s+/g, ' ').trim().slice(0, max)

/**
 * Makes a preview, or makes the shop's earlier one again on the same link (`source` + `sourceRef`). Costs nothing: a
 * ready-made design, example products and free photos. A shop that removed its preview gets no second one, and one that
 * said no gets none.
 */
export async function makePreview(input: PreviewInput, actor: string): Promise<{ id: string; token: string; filling: boolean; expiresAt: string }> {
  const name = oneLine(input.name, NAME_MAX)
  if (!name) throw new PreviewError('name')
  const country = normalCountry(input.country)
  if (signupAccess(country, await intlSignupsEnabled()) !== 'open') throw new PreviewError('country')
  if (await wantsNone(input.source, input.sourceRef)) throw new PreviewError('removed')
  const city = oneLine(input.city, 80) || null
  const { trade, products } = input
  const logo = trustedMediaUrl(input.logo)
  const look = pickLook({ name, trade, colours: input.colours, theme: input.theme, logo })
  const made = previewCatalog({ name, trade, city, logo, products, region: signupRegion({ country }) })
  const { catalog, complete } = await withKnownPictures(made.catalog)
  const r = await controlPlanePool().query(
    `INSERT INTO store_previews (token, name, trade, city, country, language, look, catalog, own_products, source, source_ref, filled_at, created_by, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10, $11, CASE WHEN $12::boolean THEN now() END, $13, now() + make_interval(days => $14::int))
     ON CONFLICT (source, source_ref) WHERE source_ref IS NOT NULL DO UPDATE SET
       name = EXCLUDED.name, trade = EXCLUDED.trade, city = EXCLUDED.city, country = EXCLUDED.country, language = EXCLUDED.language, look = EXCLUDED.look,
       catalog = EXCLUDED.catalog, own_products = EXCLUDED.own_products, revision = store_previews.revision + 1, filled_at = EXCLUDED.filled_at,
       expires_at = EXCLUDED.expires_at, updated_at = now()
     WHERE store_previews.removed_at IS NULL
     RETURNING id, token, expires_at`,
    [
      randomBytes(16).toString('base64url'), name, trade, city, country, asLocale(input.language), JSON.stringify(look), JSON.stringify(catalog), made.own,
      input.sourceRef ? input.source || 'other' : input.source || null, input.sourceRef || null, complete, actor, PREVIEW_DAYS,
    ]
  )
  const row = r.rows[0] as { id: string; token: string; expires_at: Date } | undefined
  if (!row) throw new PreviewError('removed')
  if (!complete) await afterResponse(() => fillPictures(row.id))
  return { id: row.id, token: row.token, filling: !complete, expiresAt: iso(row.expires_at)! }
}

const LIVE = 'removed_at IS NULL AND expires_at > now()'

/** The preview behind a link; null when it is unknown, ended or removed. */
export async function previewByToken(token: string): Promise<StorePreview | null> {
  if (!PREVIEW_TOKEN.test(token)) return null
  const r = await controlPlanePool().query(
    `SELECT id, token, name, trade, city, country, language, look, catalog, own_products, revision, filled_at, source_ref, expires_at FROM store_previews WHERE token = $1 AND ${LIVE}`,
    [token]
  )
  const p = r.rows[0]
  if (!p) return null
  return {
    id: p.id, token: p.token, name: p.name, trade: p.trade as ShopTrade, city: p.city, country: p.country, language: p.language, look: p.look,
    catalog: p.catalog as SampleCatalog, ownProducts: p.own_products, revision: p.revision, filling: !p.filled_at, knowsShop: !!p.source_ref,
    expiresAt: iso(p.expires_at)!,
  }
}

/** The region of the store behind a link, for the texts around its products; null when it is unknown. */
export async function previewStoreRegion(token: string): Promise<StoreRegion | null> {
  if (!PREVIEW_TOKEN.test(token)) return null
  const r = await controlPlanePool().query('SELECT country FROM store_previews WHERE token = $1', [token])
  return r.rows[0] ? signupRegion({ country: r.rows[0].country }) : null
}

/** Somebody looked at it: their browser says so once a visit, so the robots that fetch a link's card don't count. */
export async function noteOpened(token: string): Promise<boolean> {
  if (!PREVIEW_TOKEN.test(token)) return false
  const r = await controlPlanePool().query(
    `UPDATE store_previews SET opened = opened + 1, first_opened_at = COALESCE(first_opened_at, now()), last_opened_at = now()
      WHERE token = $1 AND ${LIVE} RETURNING id, (filled_at IS NULL AND updated_at < now() - interval '2 minutes') AS stuck`,
    [token]
  )
  const row = r.rows[0] as { id: string; stuck: boolean } | undefined
  // A restart cut the search for its pictures short.
  if (row?.stuck) await afterResponse(() => fillPictures(row.id))
  return !!row
}

/** The shop hears of it only now (a mail with its link): its days begin again. */
export async function renewPreview(url: string): Promise<void> {
  const token = url.split('/').pop() ?? ''
  if (PREVIEW_TOKEN.test(token)) await controlPlanePool().query(`UPDATE store_previews SET expires_at = now() + make_interval(days => $2::int) WHERE token = $1 AND ${LIVE}`, [token, PREVIEW_DAYS])
}

/** An owner made this shop theirs: the first one counts. */
export async function noteTaken(token: string, ownerId: string): Promise<void> {
  await controlPlanePool().query(`UPDATE store_previews SET taken_by = $2::uuid, taken_at = now() WHERE token = $1 AND ${LIVE} AND taken_at IS NULL`, [token, ownerId])
}

/** The shop wants it gone: everything in it is deleted, and unless an owner took it that is a no to all contact. */
export async function removeForShop(token: string): Promise<boolean> {
  if (!PREVIEW_TOKEN.test(token)) return false
  const r = await controlPlanePool().query(
    `UPDATE store_previews SET removed_at = now(), name = '', city = NULL, look = '{}'::jsonb, catalog = '{}'::jsonb, own_products = 0, updated_at = now()
      WHERE token = $1 AND removed_at IS NULL RETURNING source, source_ref, taken_at`,
    [token]
  )
  const row = r.rows[0] as { source: string | null; source_ref: string | null; taken_at: Date | null } | undefined
  if (row && !row.taken_at) await saidNo(row.source, row.source_ref)
  return !!row
}

/** Staff take a wrong one back. No opt-out: the shop may get another. One the shop removed itself stays removed. */
export async function deletePreviews(ids: string[]): Promise<number> {
  const r = await controlPlanePool().query(`DELETE FROM store_previews WHERE id = ANY($1::uuid[]) AND removed_at IS NULL`, [ids])
  return r.rowCount ?? 0
}

/** Ended ones nobody took go for good, and removed ones that name no shop. The outreach-calls cron runs it. */
export async function sweepPreviews(): Promise<number> {
  const r = await controlPlanePool().query(
    `DELETE FROM store_previews WHERE (taken_at IS NULL AND removed_at IS NULL AND expires_at < now() - make_interval(days => $1::int)) OR (removed_at IS NOT NULL AND source_ref IS NULL)`,
    [PREVIEW_KEEP_DAYS]
  )
  return r.rowCount ?? 0
}

/** Several values of one field are an or. */
export interface PreviewFilter {
  state?: PreviewState[]
  trade?: ShopTrade[]
  country?: string[]
  q?: string
  page?: number
  pageSize?: number
}

const STATE = `CASE WHEN removed_at IS NOT NULL THEN 'removed' WHEN taken_at IS NOT NULL THEN 'taken' WHEN expires_at <= now() THEN 'ended' WHEN opened > 0 THEN 'opened' ELSE 'made' END`

/** A shop's preview: where it stands, and what it was made from, to make it again with more. */
export interface ShopPreview {
  state: PreviewState
  /** Only while its link works. */
  token: string | null
  opened: number
  expiresAt: string
  /** Null once it was removed: nothing of it is left. */
  made: Pick<PreviewInput, 'trade' | 'city' | 'country' | 'language' | 'colours' | 'theme' | 'logo'> & { products: PreviewProduct[] } | null
}

/** The preview made for a shop, by the list it is on and its id there. */
export async function previewFor(source: string, sourceRef: string): Promise<ShopPreview | null> {
  const r = await controlPlanePool().query(
    `SELECT ${STATE} AS state, CASE WHEN ${LIVE} THEN token END AS token, opened, expires_at, trade, city, country, language, look, catalog, own_products
       FROM store_previews WHERE source = $1 AND source_ref = $2`,
    [source, sourceRef]
  )
  const p = r.rows[0]
  if (!p) return null
  const look = p.look as PreviewLook
  return {
    state: p.state, token: p.token, opened: p.opened, expiresAt: iso(p.expires_at)!,
    made: p.state === 'removed' ? null : {
      trade: p.trade, city: p.city, country: p.country, language: p.language, theme: look.theme, logo: look.logo,
      colours: [look.primary, look.accent].filter(Boolean).join(' ') || null, products: ownProductsOf(p.catalog, p.own_products),
    },
  }
}

/** Newest first. Removed ones have no name left and show only when asked for. */
export async function listPreviews(f: PreviewFilter = {}): Promise<PreviewList> {
  const pageSize = Math.min(Math.max(f.pageSize ?? PREVIEWS_PAGE_SIZE, 1), 200)
  const page = Math.max(f.page ?? 1, 1)
  const params: unknown[] = []
  const oneOf = (column: string, values: string[]) => `${column} = ANY($${params.push(values)}::text[])`
  const where = [f.state?.length ? oneOf(STATE, f.state) : 'removed_at IS NULL']
  if (f.trade?.length) where.push(oneOf('trade', f.trade))
  if (f.country?.length) where.push(oneOf('country', f.country))
  const q = f.q?.trim()
  if (q) {
    const like = `$${params.push(`%${q.replace(/[\\%_]/g, c => `\\${c}`)}%`)}`
    where.push(`(name ILIKE ${like} OR city ILIKE ${like})`)
  }
  const w = where.join(' AND ')
  const db = controlPlanePool()
  const [rows, count] = await Promise.all([
    db.query(
      `SELECT id, token, name, trade, city, country, language, own_products, ${STATE} AS state, (filled_at IS NULL AND updated_at > now() - interval '2 minutes') AS filling,
              opened, last_opened_at, taken_at, expires_at, created_at
         FROM store_previews WHERE ${w} ORDER BY created_at DESC, id LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
      params
    ),
    db.query(`SELECT count(*)::int AS n FROM store_previews WHERE ${w}`, params),
  ])
  return {
    rows: rows.rows.map(
      (r): PreviewRow => ({
        id: r.id, token: r.token, name: r.name, trade: r.trade, city: r.city, country: r.country, language: r.language, ownProducts: r.own_products, state: r.state,
        filling: r.filling, opened: r.opened, lastOpenedAt: iso(r.last_opened_at), takenAt: iso(r.taken_at), expiresAt: iso(r.expires_at)!, createdAt: iso(r.created_at)!,
      })
    ),
    total: count.rows[0]?.n ?? 0,
    page,
    pageSize,
  }
}
