import 'server-only'
import type { PageDoc, ThemeTokens } from '@jeffi/site-blocks'
import { controlPlanePool } from '@/lib/tenant-registry'
import { cleanBusiness, cleanContent } from '@/lib/showcase/clean'
import { getShowcaseById, updateShowcase, type ShowcaseSiteRow } from '@/lib/showcase/store'
import { SHOWCASE_PAGE_KEY, type ShowcaseBusiness, type ShowcaseContent } from '@/lib/showcase/types'
import { buildRunning, getStudioSession, saveStudioPage, updateStudioSession, type StudioSession } from '@controller/lib/site-studio/sessions'
import { copyStudioPage } from './publish'
import { startShowcaseStudio, syncShowcaseStudio } from './studio'

// A new version of a Showcase its owner holds (showcase_site_revisions), made from a redesign asked for on an outreach
// call or WhatsApp chat (lib/outreach/build/revision.ts). It is built beside the site, never onto it or the owner's
// studio. The owner previews it on the dashboard and publishes it (its page and look onto the site, the details and
// content it changes merged over theirs, their studio following) or discards it. One open (building, ready or failed)
// per site; a newer request replaces it. A custom design (kind custom, lib/showcase-custom) shares the table and the
// one-open rule but none of these functions: they see only kind redesign.

export type RevisionStatus = 'building' | 'ready' | 'failed' | 'published' | 'discarded'

/** What a finished build hands over. */
export interface RevisionMade {
  page: PageDoc
  theme: ThemeTokens
  /** The business fields it changes ('' clears one). */
  business: Partial<ShowcaseBusiness>
  /** The content lists it replaces. */
  content: Partial<ShowcaseContent>
  /** What the owner's studio takes on publish, so the editor goes on from the new design. */
  studio: { answers: Record<string, unknown>; brief: unknown; plan: unknown; direction: unknown; directions?: unknown[] }
}

export interface Revision extends Partial<RevisionMade> {
  id: string
  siteId: string
  /** custom: a custom design, which only lib/showcase-custom handles. */
  kind?: 'redesign' | 'custom'
  contactId: string | null
  status: RevisionStatus
  source: string | null
  briefHash: string | null
  request: Record<string, unknown>
  error: string | null
  createdAt: string
  readyAt: string | null
}

/** What the dashboard shows of the open one. */
export interface RevisionView {
  id: string
  status: 'building' | 'ready' | 'failed'
  /** call | chat, else null. */
  source: 'call' | 'chat' | null
  /** What was asked for, in their words. */
  asked: string[]
  createdAt: string
  readyAt: string | null
}

export type RevisionResult = { ok: true; site: ShowcaseSiteRow; contactId: string | null } | { ok: false; status: number; error: string; code?: string }

/** A build that has not finished in this long died with its process: it shows, and may be discarded, as failed. */
export const REVISION_STALE_MS = 15 * 60_000

const pool = () => controlPlanePool()
const STATUS = `(CASE WHEN status = 'building' AND updated_at < now() - make_interval(secs => ${REVISION_STALE_MS / 1000}) THEN 'failed' ELSE status END)`
const OPEN = `('building', 'ready', 'failed')`
const REDESIGN = `kind = 'redesign'`
const COLS = `id, site_id, kind, contact_id, ${STATUS} AS status, source, brief_hash, request, page, theme, business, content, studio, error, created_at, ready_at`
const VIEW_COLS = `id, site_id, ${STATUS} AS status, source, request, created_at, ready_at`

type Row = Record<string, any>
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null)
const json = (v: unknown) => (v == null ? null : JSON.stringify(v))
const rec = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

function toRevision(r: Row): Revision {
  return {
    id: r.id,
    siteId: r.site_id,
    kind: r.kind === 'custom' ? 'custom' : 'redesign',
    contactId: r.contact_id ?? null,
    status: r.status,
    source: r.source ?? null,
    briefHash: r.brief_hash ?? null,
    request: rec(r.request),
    error: r.error ?? null,
    createdAt: iso(r.created_at)!,
    readyAt: iso(r.ready_at),
    ...(r.page ? { page: r.page as PageDoc } : {}),
    ...(r.theme ? { theme: r.theme as ThemeTokens } : {}),
    ...(r.business ? { business: rec(r.business) as Partial<ShowcaseBusiness> } : {}),
    ...(r.content ? { content: rec(r.content) as Partial<ShowcaseContent> } : {}),
    ...(r.studio ? { studio: r.studio as RevisionMade['studio'] } : {}),
  }
}

/** The request's words, as the dashboard lists them. */
function askedOf(request: unknown): string[] {
  const r = rec(request)
  const words = [r.whatTheyDo, r.style, r.audience, ...(Array.isArray(r.highlights) ? r.highlights : [])]
  return words.filter((w): w is string => typeof w === 'string' && !!w.trim()).map(w => w.trim().slice(0, 160)).slice(0, 5)
}

function toView(r: Row): RevisionView {
  return {
    id: r.id,
    status: r.status,
    source: r.source === 'call' || r.source === 'chat' ? r.source : null,
    asked: askedOf(r.request),
    createdAt: iso(r.created_at)!,
    readyAt: iso(r.ready_at),
  }
}

export async function getRevision(id: string): Promise<Revision | null> {
  const r = await pool().query(`SELECT ${COLS} FROM showcase_site_revisions WHERE id = $1`, [id])
  return r.rows[0] ? toRevision(r.rows[0]) : null
}

/** The site's open new version, if any. */
export async function openRevision(siteId: string): Promise<RevisionView | null> {
  const r = await pool().query(`SELECT ${VIEW_COLS} FROM showcase_site_revisions WHERE site_id = $1 AND status IN ${OPEN} AND ${REDESIGN} ORDER BY created_at DESC LIMIT 1`, [siteId])
  return r.rows[0] ? toView(r.rows[0]) : null
}

/** The open new versions of several sites, by site. */
export async function openRevisions(siteIds: string[]): Promise<Record<string, RevisionView>> {
  if (!siteIds.length) return {}
  const r = await pool().query(
    `SELECT DISTINCT ON (site_id) ${VIEW_COLS} FROM showcase_site_revisions WHERE site_id = ANY($1::uuid[]) AND status IN ${OPEN} AND ${REDESIGN} ORDER BY site_id, created_at DESC`,
    [siteIds]
  )
  return Object.fromEntries(r.rows.map(row => [row.site_id, toView(row)]))
}

/** The site's newest version of any status: what a request for the same brief finds. */
export async function latestRevision(siteId: string): Promise<{ id: string; status: RevisionStatus; briefHash: string | null } | null> {
  const r = await pool().query(`SELECT id, ${STATUS} AS status, brief_hash FROM showcase_site_revisions WHERE site_id = $1 AND ${REDESIGN} ORDER BY created_at DESC LIMIT 1`, [siteId])
  const row = r.rows[0]
  return row ? { id: row.id, status: row.status, briefHash: row.brief_hash ?? null } : null
}

/** New versions started for the site in the last 24 hours. */
export async function revisionsToday(siteId: string): Promise<number> {
  const r = await pool().query(`SELECT count(*)::int AS n FROM showcase_site_revisions WHERE site_id = $1 AND ${REDESIGN} AND created_at > now() - interval '1 day'`, [siteId])
  return Number(r.rows[0]?.n ?? 0)
}

/** A new version, building, replacing the site's open one. Null when another request took the site at the same moment,
 *  or an open custom design holds it. */
export async function createRevision(input: { siteId: string; contactId: string | null; source: string | null; briefHash: string; request: Record<string, unknown> }): Promise<string | null> {
  const client = await pool().connect()
  try {
    await client.query('BEGIN')
    await client.query(`UPDATE showcase_site_revisions SET status = 'discarded', decided_at = now(), updated_at = now() WHERE site_id = $1 AND status IN ${OPEN} AND ${REDESIGN}`, [input.siteId])
    const r = await client.query(
      `INSERT INTO showcase_site_revisions (site_id, contact_id, source, brief_hash, request) VALUES ($1, $2, $3, $4, $5::jsonb) RETURNING id`,
      [input.siteId, input.contactId, input.source, input.briefHash, JSON.stringify(input.request)]
    )
    await client.query('COMMIT')
    return r.rows[0]?.id ?? null
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    if ((e as { code?: string })?.code === '23505') return null
    throw e
  } finally {
    client.release()
  }
}

/** The build's result; false when the version was replaced or discarded meanwhile. */
export async function finishRevision(id: string, made: RevisionMade): Promise<boolean> {
  const r = await pool().query(
    `UPDATE showcase_site_revisions SET status = 'ready', page = $2::jsonb, theme = $3::jsonb, business = $4::jsonb, content = $5::jsonb,
       studio = $6::jsonb, error = NULL, ready_at = now(), updated_at = now()
     WHERE id = $1 AND status = 'building' RETURNING id`,
    [id, json(made.page), json(made.theme), json(made.business), json(made.content), json(made.studio)]
  )
  return (r.rowCount ?? 0) > 0
}

export async function failRevision(id: string, error: string): Promise<void> {
  await pool().query(`UPDATE showcase_site_revisions SET status = 'failed', error = $2, updated_at = now() WHERE id = $1 AND status = 'building'`, [id, error.slice(0, 300)])
}

/** Adds what one platform-funded AI run spent. */
export async function addRevisionSpend(id: string, inr: number): Promise<void> {
  if (!(inr > 0)) return
  await pool().query(`UPDATE showcase_site_revisions SET spent_inr = spent_inr + $2 WHERE id = $1`, [id, Math.round(inr * 10_000) / 10_000])
}

/** The site's details and content as the version would leave them. */
export function revisedSite(site: Pick<ShowcaseSiteRow, 'business' | 'content'>, rev: Pick<Revision, 'business' | 'content'>): { business: ShowcaseBusiness; content: ShowcaseContent } {
  return {
    business: cleanBusiness({ ...site.business, ...rev.business }),
    content: rev.content && Object.keys(rev.content).length ? cleanContent({ ...site.content, ...rev.content }) : site.content,
  }
}

/** The site's ready version, for its preview. */
export async function readyRevision(siteId: string): Promise<Revision | null> {
  const r = await pool().query(`SELECT ${COLS} FROM showcase_site_revisions WHERE site_id = $1 AND status = 'ready' AND ${REDESIGN} ORDER BY created_at DESC LIMIT 1`, [siteId])
  return r.rows[0] ? toRevision(r.rows[0]) : null
}

const NOT_FOUND: RevisionResult = { ok: false, status: 404, error: 'That version could not be found.' }
const DECIDED: RevisionResult = { ok: false, status: 409, error: 'That version was already published or discarded.', code: 'decided' }

/** The owner's studio takes the new design, so the editor shows it and its Publish keeps it (best effort: the site has it already). */
export async function followStudio(session: StudioSession, rev: Pick<Revision, 'page' | 'theme' | 'studio'>, site: ShowcaseSiteRow): Promise<void> {
  await saveStudioPage(session.id, SHOWCASE_PAGE_KEY, rev.page!)
  const s = rev.studio
  // The direction carries the look, as after a studio build; a picked ready-made theme would hide it.
  const fresh = await updateStudioSession(session.id, {
    status: 'ready',
    error: null,
    theme: s?.direction ? null : (rev.theme ?? null),
    ...(s ? { answers: s.answers, brief: s.brief, plan: s.plan, direction: s.direction, ...(s.directions ? { directions: s.directions } : {}) } : {}),
  })
  if (fresh) await syncShowcaseStudio(fresh, site)
}

/** The ready version onto the owner's site (live or not, it stays as it is otherwise). */
export async function publishRevision(ownerId: string, site: ShowcaseSiteRow, id: string): Promise<RevisionResult> {
  const rev = await getRevision(id)
  if (!rev || rev.siteId !== site.id || rev.kind === 'custom') return NOT_FOUND
  if (rev.status !== 'ready' || !rev.page) return rev.status === 'building' ? { ok: false, status: 409, error: 'This version is still being made.', code: 'building' } : DECIDED
  const session = (await getStudioSession(ownerId, 'showcase', site.id)) ?? (await startShowcaseStudio(ownerId, site))
  if (buildRunning(session)) return { ok: false, status: 409, error: 'Your page is being designed in the editor. Publish this version when that is done.', code: 'running' }
  // Taken once: a second click or tab finds it published.
  const claimed = await pool().query(
    `UPDATE showcase_site_revisions SET status = 'published', decided_at = now(), decided_by = $3, updated_at = now() WHERE id = $1 AND site_id = $2 AND status = 'ready' AND ${REDESIGN} RETURNING id`,
    [id, site.id, ownerId]
  )
  if (!claimed.rowCount) return DECIDED
  let saved: ShowcaseSiteRow
  try {
    const next = { ...session, pages: { ...session.pages, [SHOWCASE_PAGE_KEY]: rev.page }, theme: rev.theme ?? session.theme, direction: rev.studio?.direction ?? session.direction }
    if (!(await copyStudioPage(site, next))) throw new Error('the page did not compile')
    const fresh = (await getShowcaseById(site.id)) ?? site
    saved = (await updateShowcase(site.id, revisedSite(fresh, rev))) ?? fresh
  } catch (err) {
    console.error('[showcase-revision] not published:', ((err as Error)?.message || 'unknown error').slice(0, 300))
    await pool().query(`UPDATE showcase_site_revisions SET status = 'ready', decided_at = NULL, decided_by = NULL WHERE id = $1 AND status = 'published'`, [id]).catch(() => {})
    return { ok: false, status: 422, error: 'This version could not be put on your site just now. Try again in a moment.', code: 'apply_failed' }
  }
  await followStudio(session, rev, saved).catch(err => console.warn('[showcase-revision] studio not updated:', (err as Error)?.message))
  return { ok: true, site: saved, contactId: rev.contactId }
}

/** A ready or failed version set aside; null when there is none to discard. */
export async function discardRevision(ownerId: string, siteId: string, id: string): Promise<{ contactId: string | null } | null> {
  const r = await pool().query(
    `UPDATE showcase_site_revisions SET status = 'discarded', decided_at = now(), decided_by = $3, updated_at = now()
      WHERE id = $1 AND site_id = $2 AND ${STATUS} IN ('ready', 'failed') AND ${REDESIGN} RETURNING contact_id`,
    [id, siteId, ownerId]
  )
  return r.rows[0] ? { contactId: r.rows[0].contact_id ?? null } : null
}
