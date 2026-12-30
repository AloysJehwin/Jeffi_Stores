import 'server-only'
import { businessWorkspace } from '@/lib/showcase/workspace'
import { createShowcaseDraft, getOwnedShowcase, updateShowcase, type ShowcaseSiteRow } from '@/lib/showcase/store'
import { setShowcaseSlug } from '@/lib/showcase/builder-data'
import { cleanBusiness, cleanContent, cleanMapPin } from '@/lib/showcase/clean'
import { cleanWords, freshReading, tradeOf, type ShowcaseWords } from '@/lib/showcase/words'
import { withMapPin } from '@/lib/showcase/map-link'
import type { ShowcaseBusiness, ShowcaseView } from '@/lib/showcase/types'
import { OWN_FIELDS, ownWordKeys } from './own-words'

// A Showcase as the builder (signup and dashboard editor) works on it: an owner may have several; each builder page
// names its site (?site=, /dashboard/showcase/[siteId]), and a new one is created as a draft by the first save of the
// Details step.

export type SaveResult = { ok: true; site: ShowcaseSiteRow } | { ok: false; error: string; field?: 'slug' | 'name' }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The site when `siteId` is a uuid this owner owns, else null. */
export const ownedShowcase = async (ownerId: string, siteId: unknown): Promise<ShowcaseSiteRow | null> =>
  typeof siteId === 'string' && UUID_RE.test(siteId) ? getOwnedShowcase(siteId, ownerId) : null

/** A Showcase studio session's site. */
export const sessionShowcase = (session: { owner_id: string; site_id?: string | null }) => ownedShowcase(session.owner_id, session.site_id)

/**
 * The workspace a new Showcase joins (its wallet pays for hosting and paid generations): the owner's active one of the
 * same business. A site for another business has none until it is published (ensureShowcaseWorkspace makes its own).
 */
const ownerWorkspace = (ownerId: string, name: string): Promise<string | null> => businessWorkspace(ownerId, name).catch(() => null)

/** The worn design drawn again for what the site has now (a review hidden, the hours given), as the call does; no AI, never fails a save. */
async function refit(site: ShowcaseSiteRow | null): Promise<void> {
  if (!site) return
  try {
    // Loaded here: design.ts reaches this file again through publish.ts.
    await (await import('./design')).refitDesign(site)
  } catch (err) {
    console.warn(`[showcase] design not drawn again for ${site.id}:`, ((err as Error)?.message || 'unknown error').slice(0, 300))
  }
}

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/**
 * What the owner left as their copy had it (`base`: the form as last loaded or saved) keeps the site's value now, so
 * a copy older than a write made meanwhile ("Write it for me", the call) never erases it; what they changed is theirs.
 */
function untouched<T extends object>(sent: T, base: object, now: object): T {
  const out: Record<string, unknown> = { ...rec(sent) }
  for (const k of new Set([...Object.keys(sent), ...Object.keys(base), ...Object.keys(now)])) {
    if (!same(rec(sent)[k], rec(base)[k])) continue
    if (rec(now)[k] === undefined) delete out[k]
    else out[k] = rec(now)[k]
  }
  return out as T
}

// What a request leaves unnamed stays as the site has it: the map link with its pin, and the language, which no form has.
const KEPT_UNNAMED = { mapUrl: ['mapUrl', 'mapPin'], language: ['language'] } as const

function keptUnnamed(sent: ShowcaseBusiness, raw: Record<string, unknown>, now: object): ShowcaseBusiness {
  const out: Record<string, unknown> = { ...rec(sent) }
  for (const [named, keys] of Object.entries(KEPT_UNNAMED)) {
    if (named in raw) continue
    for (const k of keys) {
      if (rec(now)[k] === undefined) delete out[k]
      else out[k] = rec(now)[k]
    }
  }
  return out as unknown as ShowcaseBusiness
}

/** A pin only beside the link it was read from: a link changed or emptied takes its pin along. */
function ownPin(b: ShowcaseBusiness): ShowcaseBusiness {
  const { mapPin, ...rest } = b
  return mapPin && cleanMapPin(mapPin, b.mapUrl ?? '') ? b : rest
}

/** The site's own link keeps the pin it has, or none, unread (the form autosaves); a changed link is read again. */
async function pinned(b: ShowcaseBusiness, before: ShowcaseBusiness | undefined): Promise<ShowcaseBusiness> {
  if (!before || (b.mapUrl ?? '') !== (before.mapUrl ?? '')) return withMapPin(b, before)
  const pin = b.mapPin ?? cleanMapPin(before.mapPin, b.mapUrl ?? '')
  return pin ? { ...b, mapPin: pin } : b
}

/** The page words without the ones stored over a tagline, About or profession the owner changed: theirs show at once. */
function freedWords(site: ShowcaseSiteRow, after: ShowcaseBusiness): ShowcaseWords | null {
  const changed = OWN_FIELDS.filter(f => after[f] && !same(after[f], site.business[f]))
  const words = cleanWords(site.content?.words)
  const keys = changed.length ? ownWordKeys(after, words.trade ?? tradeOf(after.profession, site.content?.services, freshReading(words)), changed, freshReading(words)).filter(k => words[k]) : []
  if (!keys.length) return null
  for (const k of keys) delete words[k]
  return words
}

/**
 * The Details step (or the editor's forms) saved for `siteId`, or, without one, a new draft created on the first save
 * that has a name and an address. `content` is left as it is when not sent. A draft's address may change; a live
 * site's not. A `siteId` the owner doesn't own is refused. With `base`, only what the owner changed is written. A
 * business that doesn't name the map link or the language keeps the site's; an empty link goes with its pin.
 */
export async function saveShowcaseDetails(ownerId: string, siteId: unknown, input: { slug?: unknown; business?: unknown; content?: unknown; base?: unknown }): Promise<SaveResult> {
  const site = siteId == null || siteId === '' ? null : await ownedShowcase(ownerId, siteId)
  if (siteId != null && siteId !== '' && !site) return done(null)
  const base = site ? rec(input.base) : {}
  // The page's words and the wishes kept for a custom design stay unless the input sends its own.
  const kept = site ? { words: site.content?.words, wishes: site.content?.wishes } : {}
  const sentContent = input.content === undefined ? undefined : cleanContent({ ...kept, ...rec(input.content) })
  const content = sentContent && site && base.content !== undefined ? untouched(sentContent, cleanContent(base.content), site.content ?? {}) : sentContent
  if (input.business === undefined && site) {
    if (!content) return { ok: true, site }
    const updated = await updateShowcase(site.id, { content })
    await refit(updated)
    return done(updated)
  }
  const sent = site ? keptUnnamed(cleanBusiness(input.business), rec(input.business), site.business) : cleanBusiness(input.business)
  const merged = site && base.business !== undefined ? untouched(sent, cleanBusiness(base.business), site.business) : sent
  // A new map link read as its place now (a few seconds at most).
  const business = await pinned(ownPin(merged), site?.business)
  if (!site) {
    if (business.name.length < 2) return { ok: false, error: 'Give your business a name.', field: 'name' }
    const created = await createShowcaseDraft({ ownerId, tenantId: await ownerWorkspace(ownerId, business.name), slug: String(input.slug ?? ''), business, content })
    return created.ok ? created : { ...created, field: 'slug' }
  }
  // The details save even when the new address can't be taken; the answer says why it wasn't.
  const freed = freedWords(site, business)
  const next = freed ? cleanContent({ ...(content ?? site.content), words: freed }) : content
  const saved = await updateShowcase(site.id, { business, ...(next ? { content: next } : {}) })
  if (!saved) return done(null)
  await refit(saved)
  if (typeof input.slug === 'string' && input.slug.trim() && input.slug.trim().toLowerCase() !== saved.slug) {
    const moved = await setShowcaseSlug(saved.id, input.slug)
    return moved.ok ? moved : { ...moved, field: 'slug' }
  }
  return { ok: true, site: saved }
}

const done = (site: ShowcaseSiteRow | null): SaveResult => (site ? { ok: true, site } : { ok: false, error: 'Your site could not be found. Reload the page.' })

/** What the page's parts read while the owner designs it: the draft's details and content, forms inert. */
export const previewView = (site: Pick<ShowcaseSiteRow, 'business' | 'content' | 'country'>): ShowcaseView => ({ business: site.business, content: site.content, leadEndpoint: null, country: site.country ?? null })

/** What the builder's client gets of a site (no billing internals). */
export function siteForClient(site: ShowcaseSiteRow | null) {
  if (!site) return null
  return {
    id: site.id,
    slug: site.slug,
    status: site.status,
    business: site.business,
    content: site.content,
    hasPage: !!site.page,
    tenantId: site.tenantId,
    publishedAt: site.publishedAt,
    paidUntil: site.paidUntil,
    freeGenerationUsedAt: site.freeGenerationUsedAt,
    generations: site.generations,
    updatedAt: site.updatedAt,
  }
}
export type ClientSite = NonNullable<ReturnType<typeof siteForClient>>
