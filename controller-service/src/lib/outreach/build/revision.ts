import { normalizeTheme } from '@jeffi/site-blocks'
import { cleanAnswers, directions, generatePage, planShowcase, runStudioFunded, runStudioWithModel, showcaseBrief, showcasePictures, showcaseStarter, studioSpentInr, StudioAiDownError, type DesignDirection, type StudioBrief } from '@/lib/site/studio'
import { siteAiKnownDown } from '@/lib/site/ai-status'
import { getShowcaseById, type ShowcaseSiteRow } from '@/lib/showcase/store'
import { starterFill } from '@/lib/showcase/starter'
import { workViews } from '@/lib/showcase/views'
import { SHOWCASE_PAGE_KEY, type ShowcaseBusiness, type ShowcaseContent } from '@/lib/showcase/types'
import { detailsAnswers } from '@controller/lib/showcase-builder/studio'
import { addRevisionSpend, createRevision, failRevision, finishRevision, getRevision, latestRevision, revisionsToday, type RevisionMade } from '@controller/lib/showcase-builder/revisions'
import { SHOWCASE_FREE_CAP_INR } from '@controller/lib/site-studio/allowance'
import { getContact } from '../contacts'
import { recordEvent } from '../events'
import type { OutreachContact } from '../types'
import { briefHash, businessWith, readBrief, readInferred, readyToBuild, studioAnswersOf, type StoredBrief } from './brief'
import { contactFacts, studioFactsOf } from './facts'
import { readBuild } from './state'
import { directionOf, pickTheme } from './sketch'
import { kindText } from './sketch-copy'
import { outreachModel } from './run'

// A redesign asked for on a call or WhatsApp for a site its owner claimed: built as a new version beside the site
// (showcase-builder/revisions.ts), never onto it or the owner's studio, for the owner to preview and publish or
// discard on their dashboard. The same generation the outreach build's first design runs (the studio's Showcase
// brief, plan, one direction and the page on the 'deep' hint), from the contact's saved brief, platform-funded within
// the Showcase free cap and recorded on the version. Run in the background; a failure is kept on the version.

/** What a request led to, for the agent's note. */
export type RevisionAsk = 'started' | 'building' | 'ready' | 'same' | 'discarded' | 'not_ready' | 'limit' | 'ai_down'

/** New versions per site in 24 hours: each is a full platform-funded design. */
export const REVISIONS_PER_DAY = 3
/** Mood pictures a new version makes when the owner has none of their own. */
const MOOD_PICTURES = 3

const errText = (err: unknown) => ((err as Error)?.message || String(err) || 'unknown error').slice(0, 300)

/** The brief's design words, kept on the version (what the owner sees it was made from). */
function requestOf(b: StoredBrief): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const k of ['whatTheyDo', 'audience', 'style', 'language'] as const) if (b[k]) out[k] = b[k]
  if (b.highlights?.length) out.highlights = b.highlights
  return out
}

/**
 * A new version for the contact's claimed site from its saved brief, unless the same brief is already made or being
 * made, the brief does not say what they do, the site AI is down or the day's versions are used.
 */
export async function requestRevision(contactId: string, source?: string | null): Promise<RevisionAsk> {
  const c = await getContact(contactId)
  const site = c?.showcase_site_id ? await getShowcaseById(c.showcase_site_id) : null
  if (!c || !site) return 'not_ready'
  const brief = readBrief(c.extra)
  if (!readyToBuild(brief)) return 'not_ready'
  const hash = briefHash(brief)
  const last = await latestRevision(site.id)
  // The same brief again (a later detail that is no design word): what it made stands, and one the owner set aside
  // stays aside. Only one that failed is made again.
  if (last?.briefHash === hash && last.status !== 'failed') return last.status === 'published' ? 'same' : last.status
  if (!last && readBuild(c.extra).hash === hash) return 'same'
  if (siteAiKnownDown()) return 'ai_down'
  if ((await revisionsToday(site.id)) >= REVISIONS_PER_DAY) {
    await recordEvent(c.id, 'revision_limit', { actor: 'build', data: { site_id: site.id } }).catch(() => {})
    return 'limit'
  }
  const id = await createRevision({ siteId: site.id, contactId: c.id, source: source ?? null, briefHash: hash, request: requestOf(brief) })
  if (!id) return 'building'
  await recordEvent(c.id, 'revision_started', { actor: 'build', data: { site_id: site.id, revision_id: id } }).catch(() => {})
  startRevisionRun(id)
  return 'started'
}

/** Never throws. */
export function startRevisionRun(id: string): void {
  void runRevision(id).catch(err => console.error('[outreach-revision] run crashed:', errText(err)))
}

/** Runs funded within `budgetInr`, recording what it spent on the version, as site-studio/funded.ts does on a studio session. */
async function funded<T>(id: string, budgetInr: number, fn: () => Promise<T>): Promise<T> {
  let spent = 0
  try {
    return await runStudioFunded(async () => {
      try {
        return await fn()
      } finally {
        spent = studioSpentInr()
      }
    }, Math.max(0, budgetInr))
  } finally {
    await addRevisionSpend(id, spent).catch(err => console.warn('[outreach-revision] spend not recorded:', errText(err)))
  }
}

/** The fields of `after` that differ from `before` ('' for one it drops). */
function changedFields(before: ShowcaseBusiness, after: ShowcaseBusiness): Partial<ShowcaseBusiness> {
  const a = after as unknown as Record<string, unknown>
  const b = before as unknown as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (JSON.stringify(a[k] ?? null) !== JSON.stringify(b[k] ?? null)) out[k] = a[k] ?? ''
  return out as Partial<ShowcaseBusiness>
}

/**
 * The content for a new kind of business: the suggestions written for the old one (marked ai) and the mood pictures
 * go, the owner's own entries stay, and fresh suggestions and pictures fill what is left empty. Nothing for the same
 * kind of business.
 */
async function contentFor(site: ShowcaseSiteRow, business: ShowcaseBusiness, b: StudioBrief): Promise<Partial<ShowcaseContent>> {
  if ((business.profession ?? '') === (site.business.profession ?? '')) return {}
  const c = site.content
  const own = <T extends { ai?: boolean }>(xs: T[] | undefined) => (xs ?? []).filter(x => !x.ai)
  const base: ShowcaseContent = { ...c, services: own(c.services), faqs: own(c.faqs) }
  const pictures = (c.pictures ?? []).filter(p => !p.sketch && (p.at !== undefined || (!p.ai && !p.credit)))
  const [suggested, moods] = await Promise.all([
    showcaseStarter(b, business).catch(() => ({ services: [], faqs: [] })),
    pictures.length || workViews(c).length >= 2 ? null : showcasePictures(b, MOOD_PICTURES).catch(() => null),
  ])
  const fill = starterFill(base, suggested, business)
  const next = { services: fill.services ?? base.services, faqs: fill.faqs ?? base.faqs, pictures: [...pictures, ...(moods?.pictures ?? [])] }
  const out: Partial<ShowcaseContent> = {}
  for (const k of ['services', 'faqs', 'pictures'] as const) if (JSON.stringify(next[k]) !== JSON.stringify(c[k] ?? [])) Object.assign(out, { [k]: next[k] })
  return out
}

/** The new design from the contact's brief, over the site's details as they are now. */
async function design(id: string, contact: OutreachContact, site: ShowcaseSiteRow): Promise<RevisionMade> {
  const brief = readBrief(contact.extra)
  const inferred = readInferred(contact.extra, brief)
  const city = contact.city || site.business.city
  const business = businessWith(site.business, brief, contact.category || null, inferred)
  const own = studioAnswersOf(brief, { seed: contact.id, category: contact.category, facts: studioFactsOf(contactFacts(contact), city), inferred })
  // As the outreach build: the tagline and an inferred about are ours, never the owner's words.
  const details = detailsAnswers({ business })
  const guessed = !!inferred.about && details.about === inferred.about
  const answers = cleanAnswers({ ...details, tagline: undefined, ...(guessed ? { about: undefined } : {}), ...own }) as unknown as Record<string, unknown>
  // The ready-made look for the new kind of business, when the studio offers no direction.
  const fallback = directionOf(pickTheme(brief.style, contact.id, null, kindText(contact.category, brief.whatTheyDo)))
  return runStudioWithModel(outreachModel(), () =>
    funded(id, SHOWCASE_FREE_CAP_INR(), async () => {
      const b = await showcaseBrief(answers)
      const plan = await planShowcase(b)
      const list = await directions(b, 1, { ask: brief.style ? `A look like: ${brief.style}` : undefined }).catch(err => {
        if (err instanceof StudioAiDownError) throw err
        return [] as DesignDirection[]
      })
      const direction = list[0] ?? fallback
      const page = plan.pages.find(p => p.key === SHOWCASE_PAGE_KEY)
      if (!page) throw new Error('the page was not planned')
      const [doc, content] = await Promise.all([generatePage({ brief: b, plan, direction }, page), contentFor(site, business, b)])
      if (!doc.order.length) throw new Error('no section could be written')
      return {
        page: doc,
        theme: normalizeTheme(direction.theme),
        business: changedFields(site.business, business),
        content,
        studio: { answers, brief: b, plan, direction, ...(list.length ? { directions: list } : {}) },
      }
    })
  )
}

/** Builds the version; never throws. False when it failed, or was replaced or discarded meanwhile. */
export async function runRevision(id: string): Promise<boolean> {
  const t0 = Date.now()
  const rev = await getRevision(id).catch(() => null)
  if (!rev || rev.status !== 'building') return false
  const contact = rev.contactId ? await getContact(rev.contactId).catch(() => null) : null
  try {
    const site = await getShowcaseById(rev.siteId)
    if (!contact || !site) throw new Error('the site or its contact is gone')
    const done = await finishRevision(id, await design(id, contact, site))
    if (done) await recordEvent(contact.id, 'revision_ready', { actor: 'build', data: { site_id: site.id, revision_id: id, ms: Date.now() - t0 } }).catch(() => {})
    return done
  } catch (err) {
    console.warn(`[outreach-revision] ${id} failed: ${errText(err)}`)
    await failRevision(id, errText(err)).catch(() => {})
    if (contact) await recordEvent(contact.id, 'revision_failed', { actor: 'build', data: { site_id: rev.siteId, revision_id: id, error: errText(err), ...(err instanceof StudioAiDownError ? { ai_down: true } : {}) } }).catch(() => {})
    return false
  }
}
