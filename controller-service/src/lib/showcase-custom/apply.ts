import 'server-only'
import type { PageDoc } from '@jeffi/site-blocks'
import { getShowcaseById, updateShowcase, type ShowcaseSiteRow } from '@/lib/showcase/store'
import { SHOWCASE_PAGE_KEY } from '@/lib/showcase/types'
import type { ShowcaseWords } from '@/lib/showcase/words'
import { buildRunning, getStudioSession, type StudioSession } from '@controller/lib/site-studio/sessions'
import { copyStudioPage } from '@controller/lib/showcase-builder/publish'
import { startShowcaseStudio } from '@controller/lib/showcase-builder/studio'
import { followStudio, revisedSite } from '@controller/lib/showcase-builder/revisions'
import { ownDesignId, recipeIdOf, withOwnRecipe } from './recipe'
import { keepPrior, move } from './store'
import type { CustomDesign, CustomPrior } from './types'

// Putting a custom design on the owner's site, or the design it replaced back: the page through the studio's compile
// and the look onto the site row (live or not, as a redesign's publish does), the owner's studio following so the
// editor goes on from what the site shows. The design before the first take-over is kept on the design (prior), once.
// What leaves the site is kept as the owner left it: the custom design's page, look and own words, or the words of the
// design showing instead of it (and its page and look while that is the one it replaced). The new design's pictures and
// details go onto the site with the first take-over only; after that they stay as the owner leaves them.

export type Applied = { ok: true; site: ShowcaseSiteRow } | { ok: false; status: number; code: 'running' | 'apply_failed' | 'no_old' }

const wordsOf = (c: { words?: ShowcaseWords } | null | undefined) => (c?.words ? { words: c.words } : null)

/** What the owner's studio shows now: the design a take-over replaces, with its words when the new one has its own. */
export function priorOf(session: StudioSession, site: ShowcaseSiteRow, d: Pick<CustomDesign, 'content'>): CustomPrior {
  return {
    page: session.pages?.[SHOWCASE_PAGE_KEY] ?? site.page ?? null,
    theme: session.theme ?? site.theme ?? null,
    studio: { answers: session.answers ?? {}, brief: session.brief, plan: session.plan, direction: session.direction, ...(session.directions?.length ? { directions: session.directions } : {}) },
    content: d.content?.words ? { words: site.content.words ?? {} } : null,
  }
}

/** Whether the studio's page is still this design: its sections keep their ids when changed, moved or copied. */
const stillThis = (live: PageDoc | null, own: PageDoc | null | undefined) => !!live && !!own?.order.some(id => live.order.includes(id))

/** Whether the studio wears the custom design: its recipe, or (no recipe on the studio) its sections. */
export function showsOwn(d: Pick<CustomDesign, 'id' | 'page'>, s: Pick<StudioSession, 'direction'> | null | undefined, page: PageDoc | null): boolean {
  const id = recipeIdOf(s)
  return id ? id === ownDesignId(d) : stillThis(page, d.page)
}

/** What shows on the site, kept as the owner left it: the custom design's page, look and words, or, once its words left
 *  the site (live 'old' or 'other'), the words of the design showing instead, with its page and look while that is the
 *  design it replaced. */
export async function keepShowing(d: CustomDesign, site: ShowcaseSiteRow, session?: StudioSession | null): Promise<void> {
  if (d.stage !== 'taken' && !(d.stage === 'changing' && d.custom.changes?.from === 'taken')) return
  const s = session !== undefined ? session : d.ownerId ? await getStudioSession(d.ownerId, 'showcase', site.id) : null
  const page = s?.pages?.[SHOWCASE_PAGE_KEY] ?? site.page ?? null
  const theme = s?.theme ?? site.theme ?? null
  const words = site.content.words ?? {}
  if (showsOwn(d, s, page)) {
    if (!page) return
    await move(d.id, { from: [d.stage], by: 'any', set: { page, ...(theme ? { theme } : {}), ...(d.content?.words ? { content: { ...d.content, words } } : {}) } })
    return
  }
  if (!d.prior || (d.custom.live ?? 'new') === 'new') return
  const itsPage = stillThis(page, d.prior.page)
  if (!itsPage && !d.prior.content?.words) return
  const prior = { ...d.prior, ...(itsPage ? { page, theme: theme ?? d.prior.theme } : {}), ...(d.prior.content?.words ? { content: { ...d.prior.content, words } } : {}) }
  await move(d.id, { from: [d.stage], by: 'any', set: { prior } })
}

/** The new design ('new') or the one before it ('old') onto the site. */
export async function applyDesign(ownerId: string, site: ShowcaseSiteRow, d: CustomDesign, which: 'new' | 'old'): Promise<Applied> {
  const session = (await getStudioSession(ownerId, 'showcase', site.id)) ?? (await startShowcaseStudio(ownerId, site))
  if (buildRunning(session)) return { ok: false, status: 409, code: 'running' }
  if (which === 'new' && d.stage === 'ready' && !d.prior) await keepPrior(d.id, priorOf(session, site, d))
  const fresh = (await getShowcaseById(site.id)) ?? site
  const prior = which === 'old' ? d.prior : null
  if (which === 'old' && !prior?.page) return { ok: false, status: 409, code: 'no_old' }
  const page = which === 'new' ? d.page : prior!.page
  const theme = which === 'new' ? d.theme : prior!.theme
  // The custom design wears its recipe, so the design list knows it (and its ready-made section tools stay off).
  const studio = which === 'new' ? (d.studio ? { ...d.studio, direction: withOwnRecipe(d.studio.direction, d) } : null) : (prior!.studio ?? null)
  if (!page) return { ok: false, status: 409, code: 'apply_failed' }
  const next: StudioSession = { ...session, pages: { ...session.pages, [SHOWCASE_PAGE_KEY]: page }, theme: theme ?? session.theme, direction: studio?.direction ?? session.direction }
  try {
    if (!(await copyStudioPage(fresh, next))) return { ok: false, status: 422, code: 'apply_failed' }
  } catch (err) {
    console.error('[showcase-custom] not put on the site:', ((err as Error)?.message || 'unknown error').slice(0, 300))
    return { ok: false, status: 422, code: 'apply_failed' }
  }
  // Leaving the site, the design that showed on it is kept as the owner left it.
  if (d.stage === 'taken' && (d.custom.live ?? 'new') !== which) await keepShowing(d, fresh, session)
  const after = (await getShowcaseById(site.id)) ?? fresh
  const first = which === 'new' && !d.prior
  // The custom design's words leave the site with it; once it left (live 'old' or 'other') they already have.
  const ownWords = (d.custom.live ?? 'new') === 'new'
  const content = first ? d.content : which === 'new' ? wordsOf(d.content) : ownWords ? wordsOf(prior!.content) : null
  const business = first ? d.business : null
  const saved = business || content ? ((await updateShowcase(site.id, revisedSite(after, { business: business ?? undefined, content: content ?? undefined }))) ?? after) : after
  await followStudio(session, { page, theme: theme ?? undefined, studio: studio ?? undefined }, saved).catch(err =>
    console.warn('[showcase-custom] studio not updated:', (err as Error)?.message)
  )
  return { ok: true, site: saved }
}
