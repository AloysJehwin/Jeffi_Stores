import 'server-only'
import { outreachSystemEmail } from '@/lib/auth/system-owners'
import { loadUsdInr } from '@/lib/billing/fx'
import { cleanBusiness } from '@/lib/showcase/clean'
import { outreachPool, type Queryable } from '../db'
import { recordEvent } from '../events'
import type { ImportSummary, Rejection } from '../import'
import { unlessSaid } from '../lead-facts'
import { agentListSpec } from '../list-schema'
import { getList, recordSync } from '../lists'
import { normalizePhone } from '../phone'
import { suppressedAmong } from '../suppress'
import type { OutreachList } from '../types'
import { PlacesError, placesProvider, searchText } from './client'
import {
  PLACES_CACHE_DAYS, PLACES_PREVIEW_HOURS, PLACES_SEARCHES_PER_HOUR, placeCategory, placesCost,
  type PlaceHit, type PlacePreviewRow, type PlaceVerdict, type PlacesSearchResult,
} from './model'

// Find businesses: a Places search becomes a preview the admin ticks rows from; only ticked, new businesses become
// contacts (source google_places, queued like any import). Every compliance gate (window, DND scrub, suppression,
// WhatsApp consent, attempts) runs at dial and send time as for any other contact. After PLACES_CACHE_DAYS the Places
// details are dropped (sweepPlacesCache); searching again refreshes them.

export const PLACES_SOURCE = 'google_places'

export const VERDICT_REASON: Record<Exclude<PlaceVerdict, 'new'>, string> = {
  exists: 'Already a contact',
  suppressed: 'Number is on the suppression list',
  no_mobile: 'No Indian mobile number on the listing',
  has_website: 'Already has a website',
  closed: 'Listed as closed',
  repeat: 'Same number as another business in this search',
}

// Listing and social pages are not a website of their own: those businesses still need one.
const NOT_A_SITE = /(^|\.)(facebook\.com|fb\.com|instagram\.com|wa\.me|whatsapp\.com|justdial\.com|indiamart\.com|linktr\.ee|business\.site|g\.page|goo\.gl|google\.com|youtube\.com|x\.com|twitter\.com|swiggy\.com|zomato\.com)$/i

/** Whether the listing's website is the business's own site (the Showcase offer is for businesses without one). */
export function ownWebsite(url: string | null): boolean {
  if (!url) return false
  try {
    return !NOT_A_SITE.test(new URL(url).hostname)
  } catch {
    return false
  }
}

export interface Known {
  /** place id -> the contact's status */
  byPlace: Map<string, string>
  /** E.164 -> the contact's status */
  byPhone: Map<string, string>
  suppressed: Set<string>
}

/** Each place's verdict against the program's contacts, the suppression list and the places before it. */
export function classify(hits: PlaceHit[], k: Known): PlacePreviewRow[] {
  const taken = new Set<string>()
  return hits.map(h => {
    const mobile = normalizePhone(h.phone)
    const row = (verdict: PlaceVerdict, contactStatus?: string): PlacePreviewRow => ({ ...h, mobile, verdict, ...(contactStatus ? { contactStatus } : {}) })
    if (k.byPlace.has(h.placeId)) return row('exists', k.byPlace.get(h.placeId))
    if (h.businessStatus && h.businessStatus !== 'OPERATIONAL') return row('closed')
    if (!mobile) return row('no_mobile')
    if (k.suppressed.has(mobile)) return row('suppressed')
    if (k.byPhone.has(mobile)) return row('exists', k.byPhone.get(mobile))
    if (ownWebsite(h.website)) return row('has_website')
    if (taken.has(mobile)) return row('repeat')
    taken.add(mobile)
    return row('new')
  })
}

export async function known(program: string, hits: PlaceHit[], db: Queryable = outreachPool()): Promise<Known> {
  const mobiles = [...new Set(hits.map(h => normalizePhone(h.phone)).filter((p): p is string => !!p))]
  const ids = hits.map(h => h.placeId)
  const [r, suppressed] = await Promise.all([
    db.query(`SELECT phone, place_id, status FROM outreach_contacts WHERE program = $1 AND (phone = ANY($2::text[]) OR place_id = ANY($3::text[]))`, [program, mobiles, ids]),
    suppressedAmong(mobiles),
  ])
  const byPlace = new Map<string, string>()
  const byPhone = new Map<string, string>()
  for (const c of r.rows as { phone: string; place_id: string | null; status: string }[]) {
    if (c.place_id) byPlace.set(c.place_id, c.status)
    byPhone.set(c.phone, c.status)
  }
  return { byPlace, byPhone, suppressed }
}

const hitOf = (r: PlaceHit): PlaceHit => ({
  placeId: r.placeId, name: r.name, address: r.address, phone: r.phone, website: r.website, types: r.types,
  primaryType: r.primaryType ?? null, primaryTypeLabel: r.primaryTypeLabel ?? null,
  businessStatus: r.businessStatus, ratingCount: r.ratingCount, mapsUrl: r.mapsUrl,
})

const ADDRESS_UNLESS_SAID = unlessSaid('outreach_contacts', 'address', 'address', 'COALESCE($2, outreach_contacts.address)')

/** Contacts found again by place id get the fresh details (a person's own words stay). */
async function refreshKnown(program: string, rows: PlacePreviewRow[], byPlace: Map<string, string>, fetchedAt: Date): Promise<number> {
  let n = 0
  for (const r of rows.filter(x => byPlace.has(x.placeId))) {
    const u = await outreachPool().query(
      `UPDATE outreach_contacts SET address = ${ADDRESS_UNLESS_SAID},
              extra = CASE WHEN $3::text IS NULL THEN extra ELSE jsonb_set(extra, '{google_maps_url}', to_jsonb($3::text)) END,
              place_fetched_at = $4, updated_at = now()
        WHERE program = $5 AND place_id = $1`,
      [r.placeId, r.address, r.mapsUrl, fetchedAt, program]
    )
    n += u.rowCount ?? 0
  }
  return n
}

/** Runs one Text Search (billed) and returns the preview; nothing is added. */
export async function previewSearch(o: { program: string; query: string; area: string; maxResults: number; actor: { id: string | null; label: string } }): Promise<PlacesSearchResult> {
  const provider = await placesProvider()
  if (!provider.enabled) throw new PlacesError('Google Places is switched off in Providers › Registry.', 409)
  if (!provider.key) throw new PlacesError(`${provider.env} is not set, so the platform cannot call Google Places. Add the key to both secret stores.`, 503)
  const pool = outreachPool()
  const recent = await pool.query(`SELECT count(*)::int AS n FROM outreach_place_searches WHERE created_at > now() - interval '1 hour'`)
  if ((recent.rows[0]?.n ?? 0) >= PLACES_SEARCHES_PER_HOUR) throw new PlacesError(`${PLACES_SEARCHES_PER_HOUR} searches ran in the last hour, the most allowed. Try again later.`, 429)

  const { places, requests } = await searchText(provider.key, `${o.query} in ${o.area}`, o.maxResults)
  const fetchedAt = new Date()
  const k = await known(o.program, places)
  const rows = classify(places, k)
  await refreshKnown(o.program, rows, k.byPlace, fetchedAt)
  const cost = placesCost(requests, (await loadUsdInr()).rate)
  const ins = await pool.query(
    `INSERT INTO outreach_place_searches (program, query, area, max_results, requests, cost_usd, result_count, results, created_by, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10) RETURNING id`,
    [o.program, o.query, o.area, o.maxResults, requests, cost.usd, rows.length, JSON.stringify(rows.map(hitOf)), o.actor.id, fetchedAt]
  )
  await recordEvent(null, 'places_searched', { actor: o.actor.label, data: { searchId: ins.rows[0].id, query: o.query, area: o.area, requests, costUsd: cost.usd, results: rows.length } })
  return { searchId: ins.rows[0].id, fetchedAt: fetchedAt.toISOString(), query: o.query, area: o.area, cost, rows }
}

async function targetList(
  db: Queryable,
  program: string,
  o: { listId?: string | null; name?: string | null; skillId?: string | null; createdBy: string | null }
): Promise<OutreachList> {
  if (o.listId) {
    const list = await getList(o.listId)
    if (!list || list.program !== program) throw new PlacesError('List not found', 404)
    if (list.source !== PLACES_SOURCE) throw new PlacesError('Businesses go into a Find businesses list. Pick one, or name a new list.', 400)
    return list
  }
  const name = o.name?.trim()
  if (!name) throw new PlacesError('Name the new list.', 400)
  const spec = await agentListSpec(o.skillId ?? null)
  if (spec.mode !== 'contacts') throw new PlacesError('That agent takes jobs, not contacts. Pick the Showcase agent or one without inputs.', 400)
  if (spec.program !== program) throw new PlacesError('That agent belongs to another program.', 400)
  const r = await db.query(
    `INSERT INTO outreach_lists (program, name, source, skill_id, mode, mapping, created_by) VALUES ($1,$2,$3,$4,'contacts','{}'::jsonb,$5) RETURNING *`,
    [program, name.slice(0, 120), PLACES_SOURCE, spec.skillId, o.createdBy]
  )
  return r.rows[0]
}

/** Adds the ticked places of a search as contacts, checked again against contacts and suppressions as they are now. */
export async function addFromSearch(o: {
  searchId: string
  placeIds: string[]
  listId?: string | null
  name?: string | null
  skillId?: string | null
  actor: { id: string | null; label: string }
}): Promise<{ list: OutreachList; summary: ImportSummary }> {
  const pool = outreachPool()
  const s = (await pool.query(`SELECT id, program, query, area, results, created_at FROM outreach_place_searches WHERE id = $1`, [o.searchId])).rows[0] as
    | { id: string; program: string; query: string; area: string; results: PlaceHit[] | null; created_at: string }
    | undefined
  if (!s) throw new PlacesError('Search not found', 404)
  if (!s.results) throw new PlacesError(`This search is older than ${PLACES_PREVIEW_HOURS} hours and its results were cleared. Search again.`, 410)
  const want = new Set(o.placeIds)
  const hits = s.results.filter(r => want.has(r.placeId))
  if (!hits.length) throw new PlacesError('Tick at least one business from this search.', 400)
  const rows = classify(hits, await known(s.program, hits))

  const client = await pool.connect()
  let list: OutreachList
  let inserted = 0
  const rejections: Rejection[] = []
  try {
    await client.query('BEGIN')
    list = await targetList(client, s.program, { ...o, createdBy: o.actor.id })
    for (const [i, r] of rows.entries()) {
      const reject = (reason: string) => rejections.push({ row: i + 1, reason: `${r.name || r.placeId}: ${reason}`, ...(r.mobile ? { phone: r.mobile } : {}) })
      if (r.verdict !== 'new') {
        reject(VERDICT_REASON[r.verdict])
        continue
      }
      if (!r.name) {
        reject('The listing has no name')
        continue
      }
      const extra = { ...(r.mapsUrl ? { google_maps_url: r.mapsUrl } : {}), place_search_id: s.id }
      const ins = await client.query(
        `INSERT INTO outreach_contacts (list_id, program, phone, business_name, category, city, address, source, extra, dnd_status, status, next_attempt_at, place_id, place_fetched_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,'unknown','queued',now(),$10,$11) ON CONFLICT DO NOTHING RETURNING id`,
        [list.id, s.program, r.mobile, r.name, placeCategory(r, s.query), s.area, r.address, PLACES_SOURCE, JSON.stringify(extra), r.placeId, s.created_at]
      )
      if (ins.rows[0]) inserted++
      else reject(VERDICT_REASON.exists)
    }
    await client.query(
      `UPDATE outreach_lists SET row_count = (SELECT count(*)::int FROM outreach_contacts WHERE list_id = $1), last_synced_at = now(), updated_at = now() WHERE id = $1`,
      [list.id]
    )
    await recordEvent(null, 'list_imported', { actor: o.actor.label, data: { listId: list.id, program: s.program, source: PLACES_SOURCE, searchId: s.id, total: rows.length, inserted, updated: 0, rejected: rejections.length } }, client)
    await client.query('COMMIT')
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    client.release()
  }
  await recordSync(list.id, { new: inserted, updated: 0, skipped: 0, errors: rejections.length, total: rows.length, writeback: 'skipped', at: new Date().toISOString() })
  return { list: (await getList(list.id)) ?? list, summary: { total: rows.length, inserted, updated: 0, rejected: rejections.length, rejections } }
}

/** A contact whose listing details just went: its site, and what the listing had said. */
interface Cleared {
  site_id: string | null
  /** No person gave the address. */
  listed: boolean
  addresses: (string | null)[]
  maps: (string | null)[]
}

const stale = (t: string) => `${t}.place_id IS NOT NULL AND ${t}.place_fetched_at < now() - make_interval(days => $1)`

/**
 * Google's cache limit: Places details older than PLACES_CACHE_DAYS go. A lead never dialled is removed (a new search
 * brings it back fresh); one with any history keeps its number, attempts and status (the compliance record), and loses
 * the address (unless a person gave it) and the Maps link, with the copies in its facts and on a site still in draft.
 * On a draft its owner holds, only what still reads as the listing had it goes. Preview rows go after PLACES_PREVIEW_HOURS.
 */
export async function sweepPlacesCache(db: Queryable = outreachPool()): Promise<{ removed: number; cleared: number; previews: number }> {
  const removed = await db.query(
    `DELETE FROM outreach_contacts c
      WHERE ${stale('c')}
        AND c.status IN ('new', 'queued') AND c.attempts = 0 AND c.last_call_id IS NULL AND c.showcase_site_id IS NULL AND c.consent_whatsapp_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM outreach_calls k WHERE k.contact_id = c.id)
        AND NOT EXISTS (SELECT 1 FROM outreach_messages m WHERE m.contact_id = c.id)
        AND NOT EXISTS (SELECT 1 FROM outreach_agent_runs a WHERE a.contact_id = c.id)
        AND NOT EXISTS (SELECT 1 FROM outreach_jobs j WHERE j.contact_id = c.id)
      RETURNING c.list_id`,
    [PLACES_CACHE_DAYS]
  )
  const listed = `COALESCE(extra->'provenance'->'address'->>'source', 'input') = 'input'`
  const cleared = await db.query(
    `WITH had AS (
       SELECT id AS had_id, ${listed} AS listed,
              jsonb_build_array(address, extra->'facts'->>'address', extra->'brief'->>'address') AS addresses,
              jsonb_build_array(extra->>'google_maps_url', extra->'facts'->>'mapsUrl') AS maps
         FROM outreach_contacts WHERE ${stale('outreach_contacts')} FOR UPDATE)
     UPDATE outreach_contacts SET address = ${unlessSaid('outreach_contacts', 'address', 'address', 'NULL')},
            extra = ((CASE WHEN had.listed THEN extra #- '{facts,address}' #- '{brief,address}' #- '{leftOut,address}' ELSE extra END) #- '{facts,mapsUrl}') - 'google_maps_url',
            place_fetched_at = NULL, updated_at = now()
       FROM had WHERE id = had_id RETURNING id, showcase_site_id AS site_id, had.listed, had.addresses, had.maps`,
    [PLACES_CACHE_DAYS]
  )
  const drafts = (cleared.rows as Cleared[]).filter(r => r.site_id)
  if (drafts.length) {
    // As a site stores them, so they compare.
    const shown = drafts.map(r => ({
      id: r.site_id,
      addresses: r.listed ? r.addresses.map(address => cleanBusiness({ address }).address).filter(Boolean) : [],
      maps: r.maps.map(mapUrl => cleanBusiness({ mapUrl }).mapUrl).filter(Boolean),
      listed: r.listed,
    }))
    const ours = `s.owner_id IN (SELECT id FROM owners WHERE lower(email) = $2)`
    const address = `((d.listed AND ${ours}) OR d.addresses ? (s.business->>'address'))`
    // A cleared map link takes its pin along (the site draws the map from either).
    const map = `(${ours} OR d.maps ? (s.business->>'mapUrl'))`
    await db.query(
      `UPDATE showcase_sites s SET updated_at = now(),
              business = (CASE WHEN ${map} THEN s.business - 'mapPin' ELSE s.business END) || (CASE WHEN ${address} THEN '{"address": ""}' ELSE '{}' END)::jsonb || (CASE WHEN ${map} THEN '{"mapUrl": ""}' ELSE '{}' END)::jsonb
         FROM jsonb_to_recordset($1::jsonb) AS d(id uuid, listed boolean, addresses jsonb, maps jsonb)
        WHERE s.id = d.id AND s.status = 'draft' AND (${address} OR ${map})`,
      [JSON.stringify(shown), outreachSystemEmail().toLowerCase()]
    )
  }
  const lists = [...new Set((removed.rows as { list_id: string | null }[]).map(r => r.list_id).filter((x): x is string => !!x))]
  if (lists.length) {
    await db.query(`UPDATE outreach_lists l SET row_count = (SELECT count(*)::int FROM outreach_contacts c WHERE c.list_id = l.id), updated_at = now() WHERE l.id = ANY($1::uuid[])`, [lists])
  }
  const previews = await db.query(`UPDATE outreach_place_searches SET results = NULL WHERE results IS NOT NULL AND created_at < now() - make_interval(hours => $1) RETURNING id`, [PLACES_PREVIEW_HOURS])
  const out = { removed: removed.rows.length, cleared: cleared.rows.length, previews: previews.rows.length }
  if (out.removed || out.cleared) await recordEvent(null, 'places_cache_swept', { actor: 'system', data: { removed: out.removed, cleared: out.cleared, days: PLACES_CACHE_DAYS } }, db)
  return out
}
