import 'server-only'
import { outreachPool } from '../db'
import { recordEvent } from '../events'
import { UNSENT_ENDS } from '../mail/model'
import { refusedAmong } from '../mail/no-contact'
import { CONTACT_RULES, type ShopWay } from './contact-rules'
import {
  SHOP_DROPPED_DAYS, SHOP_KEEP_DAYS, SHOP_SEARCHES_PER_HOUR, SHOPS_PAGE_SIZE,
  type MapShop, type ShopList, type ShopRow, type ShopSearchResult, type ShopStatus, type ShopTrade,
} from './model'
import { askMap, readShops } from './open-map'
import type { ShopRegion } from './regions'

// The list of shops found on the open map (outreach_shops). Nothing here calls or writes to anyone: a shop is contacted
// only by a later step that asks the country's rules, the suppression list and the daily limits again.

const SEARCH_EVENT = 'shop_search'

export class ShopSearchError extends Error {
  constructor(public code: 'country' | 'tooMany', public status: number) {
    super(`Shop search refused (${code})`)
    this.name = 'ShopSearchError'
  }
}

/** Shops that are contacts already, said no to us, were written to, or stand on the list under another entry of the map. */
async function knownAmong(shops: MapShop[]): Promise<Set<string>> {
  const phones = shops.flatMap(s => s.phone ?? [])
  const mails = shops.flatMap(s => s.email ?? [])
  const [refused, taken] = await Promise.all([
    refusedAmong({ phones, emails: mails }),
    outreachPool().query(
      `SELECT phone AS contact, NULL AS ref FROM outreach_contacts WHERE phone = ANY($1::text[])
       UNION ALL
       SELECT COALESCE(phone, email), source_ref FROM outreach_shops WHERE phone = ANY($1::text[]) OR email = ANY($2::text[])
       UNION ALL
       SELECT t.address, s.source_ref FROM outreach_mail_threads t LEFT JOIN outreach_shops s ON s.id = t.shop_id WHERE t.address = ANY($2::text[]) AND NOT t.is_test`,
      [phones, mails]
    ),
  ])
  const refs = new Map(shops.map(s => [s.phone ?? s.email, s.ref]))
  const known = (taken.rows as { contact: string; ref: string | null }[]).filter(r => r.ref !== refs.get(r.contact)).map(r => r.contact)
  return new Set([...refused, ...known])
}

/** One search of the map; what may be contacted goes on the list, a shop found again is brought up to date. */
export async function findShops(o: { region: ShopRegion; trades: ShopTrade[]; withoutWebsite: boolean; actor: string }): Promise<ShopSearchResult> {
  const country = o.region.code.slice(0, 2)
  if (CONTACT_RULES[country]?.state !== 'open') throw new ShopSearchError('country', 409)
  const db = outreachPool()
  const recent = await db.query(`SELECT count(*)::int AS n FROM outreach_events WHERE kind = $1 AND created_at > now() - interval '1 hour'`, [SEARCH_EVENT])
  if ((recent.rows[0]?.n ?? 0) >= SHOP_SEARCHES_PER_HOUR) throw new ShopSearchError('tooMany', 429)
  await recordEvent(null, SEARCH_EVENT, { actor: o.actor, data: { region: o.region.code, trades: o.trades, withoutWebsite: o.withoutWebsite } })

  const { elements, cut } = await askMap(o.region, o.trades)
  const { found, shops, left } = readShops(elements, o.region, o)
  const known = shops.length ? await knownAmong(shops) : new Set<string>()
  const keep = shops.filter(s => !known.has((s.phone ?? s.email) as string))
  const saved = keep.length ? await save(country, o.region.code, keep, o.actor) : { added: 0, updated: 0 }
  return { found, ...saved, left: { ...left, known: shops.length - keep.length }, cut }
}

async function save(country: string, region: string, shops: MapShop[], actor: string): Promise<{ added: number; updated: number }> {
  const r = await outreachPool().query(
    `INSERT INTO outreach_shops (source_ref, name, trade, country, region, city, address, language, phone, email, website, social, hours, way, listed_at, found_by)
     SELECT x.ref, x.name, x.trade, $2::text, $3::text, x.city, x.address, x.language, x.phone, x.email, x.website, x.social, x.hours, x.way, x."listedAt", $4::text
       FROM jsonb_to_recordset($1::jsonb) AS x(ref text, name text, trade text, city text, address text, language text, phone text, email text,
            website text, social text, hours text, way text, "listedAt" timestamptz)
     ON CONFLICT (source, source_ref) DO UPDATE SET name = EXCLUDED.name, trade = EXCLUDED.trade, region = EXCLUDED.region, city = EXCLUDED.city,
            address = EXCLUDED.address, language = EXCLUDED.language, phone = EXCLUDED.phone, email = EXCLUDED.email, website = EXCLUDED.website,
            social = EXCLUDED.social, hours = EXCLUDED.hours, way = EXCLUDED.way, listed_at = EXCLUDED.listed_at, updated_at = now(),
            -- What a person saw was about the address before.
            seen_note = CASE WHEN outreach_shops.email IS NOT DISTINCT FROM EXCLUDED.email THEN outreach_shops.seen_note END
      WHERE outreach_shops.status = 'found'
     RETURNING (xmax = 0) AS added`,
    [JSON.stringify(shops), country, region, actor]
  )
  const added = (r.rows as { added: boolean }[]).filter(x => x.added).length
  return { added, updated: r.rows.length - added }
}

/** Several values of one field are an or. */
export interface ShopFilter {
  country?: string[]
  region?: string[]
  trade?: ShopTrade[]
  way?: ShopWay[]
  /** yes: has a site of its own. */
  website?: 'yes' | 'no'
  q?: string
  status?: ShopStatus
  page?: number
  pageSize?: number
}

/** Where our mails to a listed shop stand. Drafts that were given up before one was sent don't count: it may be written to again. */
const MAIL_STATE = `(SELECT t.state FROM outreach_mail_threads t WHERE t.shop_id = outreach_shops.id AND NOT t.is_test
    AND (COALESCE(t.reason, '') NOT IN (${UNSENT_ENDS.map(r => `'${r}'`).join(', ')}) OR EXISTS (SELECT 1 FROM outreach_mails m WHERE m.thread_id = t.id AND m.claimed_at IS NOT NULL)))`

const iso = (d: unknown) => (d == null ? null : new Date(d as string).toISOString())
const toRow = (r: Record<string, any>): ShopRow => ({
  id: r.id, ref: r.source_ref, name: r.name, trade: r.trade, country: r.country, region: r.region, city: r.city, address: r.address,
  language: r.language, phone: r.phone, email: r.email, website: r.website, social: r.social, hours: r.hours, way: r.way, status: r.status,
  listedAt: iso(r.listed_at), createdAt: iso(r.created_at) as string,
  seen: r.seen_note ? { note: r.seen_note, by: r.seen_by ?? '', at: iso(r.seen_at) as string } : null, mail: r.mail_state ?? null,
})

export async function listShops(f: ShopFilter = {}): Promise<ShopList> {
  const pageSize = Math.min(Math.max(f.pageSize ?? SHOPS_PAGE_SIZE, 1), 500)
  const page = Math.max(f.page ?? 1, 1)
  const params: unknown[] = [f.status ?? 'found']
  // A dropped shop past its keeping time has no name left.
  const where = ['status = $1', `name <> ''`]
  const oneOf = (column: string, values: string[] | undefined) => {
    if (values?.length) where.push(`${column} = ANY($${params.push(values)}::text[])`)
  }
  oneOf('country', f.country)
  oneOf('region', f.region)
  oneOf('trade', f.trade)
  oneOf('way', f.way)
  if (f.website) where.push(`website IS ${f.website === 'yes' ? 'NOT ' : ''}NULL`)
  const q = f.q?.trim()
  if (q) {
    const like = `$${params.push(`%${q.replace(/[\\%_]/g, c => `\\${c}`)}%`)}`
    where.push(`(name ILIKE ${like} OR city ILIKE ${like} OR phone LIKE ${like} OR email ILIKE ${like})`)
  }
  const w = where.join(' AND ')
  const db = outreachPool()
  const [rows, count] = await Promise.all([
    db.query(`SELECT *, ${MAIL_STATE} AS mail_state FROM outreach_shops WHERE ${w} ORDER BY (website IS NULL) DESC, listed_at DESC NULLS LAST, id LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`, params),
    db.query(`SELECT count(*)::int AS n FROM outreach_shops WHERE ${w}`, params),
  ])
  return { rows: rows.rows.map(toRow), total: count.rows[0]?.n ?? 0, page, pageSize }
}

/** Those of them that are still on the list. */
export async function shopsByIds(ids: string[]): Promise<ShopRow[]> {
  const r = await outreachPool().query(`SELECT *, ${MAIL_STATE} AS mail_state FROM outreach_shops WHERE id = ANY($1::uuid[]) AND status = 'found' AND name <> ''`, [ids])
  return r.rows.map(toRow)
}

/** The states that have shops, taken-off ones included. */
export async function shopRegions(): Promise<string[]> {
  const r = await outreachPool().query(`SELECT DISTINCT region FROM outreach_shops WHERE name <> ''`)
  return (r.rows as { region: string }[]).map(x => x.region)
}

/** Takes shops off the list or puts them back. A dropped one is not found again. */
export async function setShopStatus(ids: string[], status: ShopStatus, actor: string): Promise<number> {
  const r = await outreachPool().query(`UPDATE outreach_shops SET status = $2::text, updated_at = now() WHERE id = ANY($1::uuid[]) AND status <> $2::text AND name <> ''`, [ids, status])
  const n = r.rowCount ?? 0
  if (n) await recordEvent(null, `shops_${status}`, { actor, data: { ids, count: n } })
  return n
}

/**
 * A person looked at the shop's own page and wrote down what stands there about its address. Australia's rules ask for
 * that before a mail (contact-rules.ts, way mail_check).
 */
export async function noteSeen(id: string, note: string, actor: string): Promise<boolean> {
  const r = await outreachPool().query(
    `UPDATE outreach_shops SET seen_note = $2, seen_by = $3, seen_at = now(), updated_at = now() WHERE id = $1 AND way = 'mail_check' AND status = 'found' AND name <> ''`,
    [id, note, actor]
  )
  if (r.rowCount) await recordEvent(null, 'shop_seen', { actor, data: { id } })
  return !!r.rowCount
}

/** Deletes shops nobody used or found again, and every detail of a dropped one but its map reference. */
export async function sweepShops(): Promise<{ deleted: number; cleared: number }> {
  const db = outreachPool()
  const gone = await db.query(`DELETE FROM outreach_shops WHERE status = 'found' AND updated_at < now() - make_interval(days => $1::int)`, [SHOP_KEEP_DAYS])
  const cleared = await db.query(
    `UPDATE outreach_shops SET name = '', city = NULL, address = NULL, phone = NULL, email = NULL, website = NULL, social = NULL, hours = NULL, seen_note = NULL, seen_by = NULL, seen_at = NULL
      WHERE status = 'dropped' AND name <> '' AND updated_at < now() - make_interval(days => $1::int)`,
    [SHOP_DROPPED_DAYS]
  )
  return { deleted: gone.rowCount ?? 0, cleared: cleared.rowCount ?? 0 }
}
