import 'server-only'
import { getShowcaseById, updateShowcase, type ShowcaseSiteRow } from '@/lib/showcase/store'
import { SHOWCASE_PAGE_KEY } from '@/lib/showcase/types'
import { buildRunning, getStudioSession, type StudioSession } from '@controller/lib/site-studio/sessions'
import { copyStudioPage } from '@controller/lib/showcase-builder/publish'
import { startShowcaseStudio } from '@controller/lib/showcase-builder/studio'
import { followStudio, revisedSite } from '@controller/lib/showcase-builder/revisions'
import { keepPrior } from './store'
import type { CustomDesign, CustomPrior } from './types'

// Putting a custom design on the owner's site, or the design it replaced back: the page through the studio's compile
// and the look onto the site row (live or not, as a redesign's publish does), the owner's studio following so the
// editor goes on from what the site shows. The design before the first take-over is kept on the design (prior), once.

export type Applied = { ok: true; site: ShowcaseSiteRow } | { ok: false; status: number; code: 'running' | 'apply_failed' | 'no_old' }

/** What the owner's studio shows now: the design a take-over replaces. */
function priorOf(session: StudioSession, site: ShowcaseSiteRow): CustomPrior {
  return {
    page: session.pages?.[SHOWCASE_PAGE_KEY] ?? site.page ?? null,
    theme: session.theme ?? site.theme ?? null,
    studio: { answers: session.answers ?? {}, brief: session.brief, plan: session.plan, direction: session.direction, ...(session.directions?.length ? { directions: session.directions } : {}) },
  }
}

/** The new design ('new') or the one before it ('old') onto the site. */
export async function applyDesign(ownerId: string, site: ShowcaseSiteRow, d: CustomDesign, which: 'new' | 'old'): Promise<Applied> {
  const session = (await getStudioSession(ownerId, 'showcase', site.id)) ?? (await startShowcaseStudio(ownerId, site))
  if (buildRunning(session)) return { ok: false, status: 409, code: 'running' }
  if (which === 'new' && d.stage === 'ready' && !d.prior) await keepPrior(d.id, priorOf(session, site))
  const fresh = (await getShowcaseById(site.id)) ?? site
  const prior = which === 'old' ? d.prior : null
  if (which === 'old' && !prior?.page) return { ok: false, status: 409, code: 'no_old' }
  const page = which === 'new' ? d.page : prior!.page
  const theme = which === 'new' ? d.theme : prior!.theme
  const studio = which === 'new' ? d.studio : (prior!.studio ?? null)
  if (!page) return { ok: false, status: 409, code: 'apply_failed' }
  const next: StudioSession = { ...session, pages: { ...session.pages, [SHOWCASE_PAGE_KEY]: page }, theme: theme ?? session.theme, direction: studio?.direction ?? session.direction }
  try {
    if (!(await copyStudioPage(fresh, next))) return { ok: false, status: 422, code: 'apply_failed' }
  } catch (err) {
    console.error('[showcase-custom] not put on the site:', ((err as Error)?.message || 'unknown error').slice(0, 300))
    return { ok: false, status: 422, code: 'apply_failed' }
  }
  const after = (await getShowcaseById(site.id)) ?? fresh
  const saved = which === 'new' ? ((await updateShowcase(site.id, revisedSite(after, { business: d.business ?? undefined, content: d.content ?? undefined }))) ?? after) : after
  await followStudio(session, { page, theme: theme ?? undefined, studio: studio ?? undefined }, saved).catch(err =>
    console.warn('[showcase-custom] studio not updated:', (err as Error)?.message)
  )
  return { ok: true, site: saved }
}
