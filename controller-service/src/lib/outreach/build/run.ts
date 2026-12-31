import { runStudioWithModel, StudioAiDownError, type StudioModel } from '@/lib/site/studio'
import { AI_UNAVAILABLE_MESSAGE } from '@/lib/site/ai-status'
import { getShowcaseById, recordShowcaseGeneration, type ShowcaseSiteRow } from '@/lib/showcase/store'
import { SHOWCASE_PAGE_KEY } from '@/lib/showcase/types'
import { qaShowcasePage, type QaReport } from '@controller/lib/showcase-builder/qa'
import { copyStudioPage, publishOwnerShowcase } from '@controller/lib/showcase-builder/publish'
import { recipeOf } from '@controller/lib/showcase-builder/design'
import { firstDesign } from '@controller/lib/showcase-builder/pick'
import { startShowcaseStudio } from '@controller/lib/showcase-builder/studio'
import { writeWords } from '@controller/lib/showcase-builder/write-words'
import { checkTrade } from '@controller/lib/showcase-builder/trade-check'
import { getStudioSession, getStudioSessionById, type StudioSession } from '@controller/lib/site-studio/sessions'
import { siteHolderId } from '../claim'
import { getContact } from '../contacts'
import { recordEvent } from '../events'
import { readBrief, readInferred, siteLanguageCode, wordsHash, wordsNotesOf } from './brief'
import { finishRun, readBuild, withContact, writeExtra } from './state'
import { tellWishes } from './wishes'
import { reconcileBrief } from './reconcile'
import { redraw } from './site-queue'
import { contactFacts, factStatsOf, writeFactStats } from './facts'

// The words of a call's site, in the background once a person has spoken (build.ts mergeBrief): the one design they saw
// stays, the words are written in one call on the site's budget (showcase-builder/write-words.ts), and the page is drawn
// again for what the site has then. Another trade they name writes the words again around the texts they asked for. A
// failure keeps the page and is recorded in outreach_events; a yes to going live publishes when the run ends (auto-publish.ts).

const MODELS: StudioModel[] = ['deep', 'agent', 'fast']
/** The gateway hint the words are written on: the studio's ('deep') unless OUTREACH_STUDIO_MODEL says otherwise. */
export const outreachModel = (): StudioModel => MODELS.find(m => m === process.env.OUTREACH_STUDIO_MODEL) ?? 'deep'

const errText = (err: unknown) => ((err as Error)?.message || String(err) || 'unknown error').slice(0, 300)

/** The studio's page onto the site: a draft takes it at once; a live one (still the outreach owner's) is published again. */
export async function pushPage(site: ShowcaseSiteRow, session: StudioSession | null): Promise<boolean> {
  if (!session?.pages?.[SHOWCASE_PAGE_KEY]) return false
  if (site.status === 'draft') return copyStudioPage(site, session)
  if (site.status === 'live') return (await publishOwnerShowcase(site.ownerId, site.id)).ok
  return false
}

/** The design checks on a built page: what they find goes to the contact's log, a fixed page onto the site the way the build's own went. */
export async function checkPage(contactId: string, siteId: string, session: StudioSession): Promise<{ session: StudioSession; report: QaReport | null }> {
  const qa = await qaShowcasePage(session, await getShowcaseById(siteId).catch(() => null))
  if (!qa) return { session, report: null }
  if (qa.report.found || qa.report.left.length) await recordEvent(contactId, 'build_qa', { actor: 'build', data: { ...qa.report } }).catch(() => {})
  if (!qa.report.fixed) return { session, report: qa.report }
  const fresh = await getShowcaseById(siteId)
  if (fresh) await pushPage(fresh, qa.session)
  return { session: qa.session, report: qa.report }
}

type RunResult = { ok: boolean; kind: 'first' | 'follow_up'; error?: string; spentInr?: number; aiDown?: boolean }

/** One run of the words; `follow_up` is one for another trade, after the first words were written. */
async function runOnce(contactId: string): Promise<RunResult> {
  const contact0 = await getContact(contactId)
  const site0 = contact0?.showcase_site_id ? await getShowcaseById(contact0.showcase_site_id) : null
  if (!contact0 || !site0) return { ok: false, kind: 'first', error: 'no site to build' }
  const kind: RunResult['kind'] = readBuild(contact0.extra).builtAt ? 'follow_up' : 'first'
  if (site0.ownerId !== (await siteHolderId(contact0)) || contact0.status === 'claimed') return { ok: false, kind, error: 'the site was claimed' }
  // The brief checked against what they said: corrections onto the contact, the site's details follow them
  // (build.ts updateSketch), what the call missed inferred. Then everything is read again.
  const checked = await reconcileBrief(contactId, site0)
  const contact = (checked && (await getContact(contactId))) || contact0
  const brief = readBrief(contact.extra)
  if (checked) await import('../build').then(m => m.updateSketch(contact, brief, readBuild(contact.extra))).catch(err => console.warn(`[outreach-build] sketch not updated after the check for ${contactId}: ${errText(err)}`))
  let site = (await getShowcaseById(site0.id)) ?? site0
  const session = await startShowcaseStudio(site.ownerId, site)
  const spent = async () => Number((await getStudioSessionById(session.id))?.spent_inr ?? 0)
  // The design they saw stays; a site whose design never landed gets its first now (no AI).
  if (!recipeOf(session) && !session.pages?.[SHOWCASE_PAGE_KEY]) {
    const r = await firstDesign(site, { wish: brief.style })
    if (!r.ok) return { ok: false, kind, error: r.error }
    site = r.site
  }
  const facts = contactFacts(contact)
  if (kind === 'first') await writeFactStats(site.id, factStatsOf(facts, contact.city || site.business.city, siteLanguageCode(brief))).catch(() => {})
  const notes = wordsNotesOf(brief, { notes: facts.notes, inferred: readInferred(contact.extra, brief) })
  const keep = kind === 'follow_up' ? { fresh: true, keep: readBuild(contact.extra).ownWords ?? [] } : {}
  const w = await runStudioWithModel(outreachModel(), async () => writeWords((await getShowcaseById(site.id)) ?? site, { notes, ...keep }))
  if (!w.ok) return { ok: false, kind, error: w.error, spentInr: await spent(), ...(w.code === 'ai_down' ? { aiDown: true } : {}) }
  // Once, on the first build: the words and pictures checked against the kind of business, one repair (trade-check.ts).
  if (kind === 'first') {
    const tc = await runStudioWithModel(outreachModel(), () => checkTrade(w.site, { from: 'call', pictures: s => import('./sketch-content').then(m => m.sitePictures(s)) }))
    if (tc.fixed.length) await recordEvent(contactId, 'build_qa', { actor: 'build', data: { trade: tc } }).catch(() => {})
  }
  // The services and questions the words brought can change which versions the design shows; then the checks.
  const redrawn = await redraw(w.site.id)
  const after = await getStudioSessionById(session.id)
  if (after?.pages?.[SHOWCASE_PAGE_KEY]) {
    const done = (await checkPage(contactId, site.id, after)).session
    // A live site (still the outreach owner's) shows the words at once; a page drawn again is published again.
    if (redrawn && w.site.status === 'live') await pushPage(w.site, done).catch(err => console.warn(`[outreach-build] live page not updated for ${contactId}: ${errText(err)}`))
  }
  if (kind === 'follow_up') await recordShowcaseGeneration(site.id).catch(err => console.warn('[outreach-build] generation not counted:', errText(err)))
  return { ok: true, kind, spentInr: await spent() }
}

/** Runs the claimed generation and any follow-up queued behind it; never throws. */
export function startRun(contactId: string, runId: string): void {
  void runLoop(contactId, runId).catch(err => console.error('[outreach-build] run crashed:', errText(err)))
}

export async function runLoop(contactId: string, runId: string): Promise<void> {
  for (;;) {
    const t0 = Date.now()
    let r: RunResult
    try {
      r = await runOnce(contactId)
    } catch (err) {
      r = { ok: false, kind: 'first', error: errText(err), aiDown: err instanceof StudioAiDownError }
    }
    // The site AI being down (thrown, or reported by the build as its message) refunds the run and parks the design.
    const aiDown = !r.ok && (!!r.aiDown || !!r.error?.includes(AI_UNAVAILABLE_MESSAGE))
    const ms = Date.now() - t0
    if (!r.ok) console.warn(`[outreach-build] ${r.kind} generation failed for ${contactId}: ${r.error}`)
    await recordEvent(contactId, r.ok ? 'build_finished' : 'build_failed', {
      actor: 'build',
      data: { kind: r.kind, ms, ...(aiDown ? { ai_down: true } : {}), ...(r.spentInr !== undefined ? { spent_inr: r.spentInr } : {}), ...(r.error ? { error: r.error } : {}) },
    }).catch(() => {})
    const again = await withContact(contactId, async (c, tx) => {
      const f = finishRun(readBuild(c.extra), runId, { ok: r.ok, ms, error: r.error, aiDown }, wordsHash(readBrief(c.extra)))
      if (!f) return false
      await writeExtra(tx, contactId, { build: f.next })
      await tellWishes(contactId, f.told, tx)
      if (f.again) await recordEvent(contactId, 'build_started', { actor: 'build', data: { build: f.next.builds, follow_up: true } }, tx)
      return f.again
    }).catch(err => {
      console.error('[outreach-build] run state not saved:', errText(err))
      return false
    })
    if (!again) {
      // A workflow's build node waits for this; fire and forget.
      void import('../workflows/engine').then(m => m.emitSiteEvent(contactId, 'site.ready', { ok: r.ok }, `site.ready:${contactId}:${runId}`)).catch(() => {})
      await import('./auto-publish').then(m => m.publishWhenBuilt(contactId)).catch(err => console.error('[outreach-build] publish after build failed:', errText(err)))
      return
    }
  }
}
