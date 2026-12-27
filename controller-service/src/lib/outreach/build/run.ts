import { cleanAnswers, directions, planShowcase, runStudioWithModel, showcaseBrief, StudioAiDownError, type DesignDirection, type StudioModel } from '@/lib/site/studio'
import { AI_UNAVAILABLE_MESSAGE } from '@/lib/site/ai-status'
import { getShowcaseById, recordShowcaseGeneration, type ShowcaseSiteRow } from '@/lib/showcase/store'
import { SHOWCASE_PAGE_KEY } from '@/lib/showcase/types'
import { runShowcaseBuild } from '@controller/lib/showcase-builder/build'
import { qaShowcasePage, type QaReport } from '@controller/lib/showcase-builder/qa'
import { copyStudioPage, publishOwnerShowcase } from '@controller/lib/showcase-builder/publish'
import { detailsAnswers, startShowcaseStudio } from '@controller/lib/showcase-builder/studio'
import { runPageRebuild } from '@controller/lib/site-studio/build'
import { freeBudgetLeft, funded } from '@controller/lib/site-studio/funded'
import { BUDGET_INR, SHOWCASE_FREE_CAP_INR } from '@controller/lib/site-studio/allowance'
import type { SseSend } from '@controller/lib/site-studio/http'
import { claimBuild, claimRebuild, getStudioSession, getStudioSessionById, updateStudioSession, type StudioSession } from '@controller/lib/site-studio/sessions'
import { siteHolderId } from '../claim'
import { getContact } from '../contacts'
import { recordEvent } from '../events'
import { briefHash, readBrief, readInferred, siteLanguageCode, studioAnswersOf } from './brief'
import { finishRun, readBuild, withContact, writeExtra } from './state'
import { reconcileBrief } from './reconcile'
import { kindText, stylesFor } from './sketch-copy'
import type { UiStyleId } from '@/lib/site/studio/ui-styles'
import { directionOf, pickTheme, wornTheme } from './sketch'
import { contactFacts, factStatsOf, studioFactsOf, writeFactStats } from './facts'

// The full generation, run in the background while the call goes on (never awaited by a tool). It is the studio's own
// Showcase generation, the ecom studio's own: the first is the site's free one (runShowcaseBuild: claimed, counted,
// starter content and mood pictures, the page copied onto the draft) on the 'deep' hint (Opus) like the ecom first
// design, in the direction the studio would offer first (steered by the style they named); each follow-up is the
// studio's "design this page again" (runPageRebuild) on the newer brief. Both run platform-funded (runStudioFunded:
// ai_usage priced but no store's wallet touched), the first within SHOWCASE_STUDIO_BUDGET_INR. A failure leaves the
// page as it was (the sketch, or the last design) and is recorded in outreach_events; nothing is thrown to the caller.
// When the run ends and they had said yes to going live, the site is published and the links sent (auto-publish.ts).

const MODELS: StudioModel[] = ['deep', 'agent', 'fast']
const override = () => MODELS.find(m => m === process.env.OUTREACH_STUDIO_MODEL)
/** The gateway hint the full designs write on: the ecom studio's ('deep', Opus) unless OUTREACH_STUDIO_MODEL says otherwise. */
export const outreachModel = (): StudioModel => override() ?? 'deep'
/** A single section changed mid-call: Sonnet ('agent') for speed, unless OUTREACH_STUDIO_MODEL says otherwise. */
export const outreachTweakModel = (): StudioModel => override() ?? 'agent'

/** The free generation is used for the first design while this much of its budget (₹) is left. */
const MIN_FIRST_INR = 40
/** How long a run waits for the studio when a change holds it. */
const CLAIM_WAIT_MS = 90_000

const quiet: SseSend = () => {}
const errText = (err: unknown) => ((err as Error)?.message || String(err) || 'unknown error').slice(0, 300)

async function waitFor<T>(claim: () => Promise<T | null>, ms = CLAIM_WAIT_MS): Promise<T | null> {
  const until = Date.now() + ms
  for (;;) {
    const got = await claim()
    if (got || Date.now() >= until) return got
    await new Promise(r => setTimeout(r, 2000))
  }
}

/** The studio's page onto the site: a draft takes it at once; a live one (still the outreach owner's) is published again. */
export async function pushPage(site: ShowcaseSiteRow, session: StudioSession | null): Promise<boolean> {
  if (!session?.pages?.[SHOWCASE_PAGE_KEY]) return false
  if (site.status === 'draft') return copyStudioPage(site, session)
  if (site.status === 'live') return (await publishOwnerShowcase(site.ownerId, site.id)).ok
  return false
}

/** The design checks on a built page: what they find goes to the contact's log, a fixed page onto the site the way the build's own went. */
export async function checkPage(contactId: string, siteId: string, session: StudioSession): Promise<{ session: StudioSession; report: QaReport | null }> {
  const qa = await qaShowcasePage(session)
  if (!qa) return { session, report: null }
  if (qa.report.found) await recordEvent(contactId, 'build_qa', { actor: 'build', data: { ...qa.report } }).catch(() => {})
  if (!qa.report.fixed) return { session, report: qa.report }
  const fresh = await getShowcaseById(siteId)
  if (fresh) await pushPage(fresh, qa.session)
  return { session: qa.session, report: qa.report }
}

type RunResult = { ok: boolean; kind: 'first' | 'follow_up'; error?: string; spentInr?: number; aiDown?: boolean }

async function runOnce(contactId: string): Promise<RunResult> {
  const contact0 = await getContact(contactId)
  const site0 = contact0?.showcase_site_id ? await getShowcaseById(contact0.showcase_site_id) : null
  if (!contact0 || !site0) return { ok: false, kind: 'first', error: 'no site to build' }
  if (site0.ownerId !== (await siteHolderId(contact0)) || contact0.status === 'claimed') return { ok: false, kind: 'first', error: 'the site was claimed' }
  const session0 = (await getStudioSession(site0.ownerId, 'showcase', site0.id)) ?? (await startShowcaseStudio(site0.ownerId, site0))
  // The brief checked against what they said: corrections onto the contact, the site's details and the sketch follow
  // them (build.ts updateSketch), what the call missed inferred. Then everything is read again.
  const checked = await reconcileBrief(contactId, session0.id)
  const contact = (checked && (await getContact(contactId))) || contact0
  const brief = readBrief(contact.extra)
  if (checked) await import('../build').then(m => m.updateSketch(contact, brief, readBuild(contact.extra))).catch(err => console.warn(`[outreach-build] sketch not updated after the check for ${contactId}: ${errText(err)}`))
  const site = (checked && (await getShowcaseById(site0.id))) || site0
  const session = (checked && (await getStudioSession(site.ownerId, 'showcase', site.id))) || session0
  // The lead's real numbers and the look for its kind of business, fixed per lead (an earlier choice stays across runs
  // while it suits the kind of business, which a correction may have changed).
  const city = contact.city || site.business.city
  const facts = contactFacts(contact)
  const inferred = readInferred(contact.extra, brief)
  const own = studioAnswersOf(brief, { seed: contactId, category: contact.category, facts: studioFactsOf(facts, city), inferred })
  const was = typeof session.answers?.uiStyle === 'string' ? session.answers.uiStyle : ''
  const kept = was && stylesFor(kindText(contact.category, brief.whatTheyDo)).includes(was as UiStyleId) ? { uiStyle: was } : {}
  // The tagline on the site is ours (the sketch's or inferred), never theirs, and so is an inferred about: the studio
  // reads both as the owner's words, so it gets neither (the inferred ones reach it marked, in the notes).
  const details = detailsAnswers(site)
  const guessed = !!inferred.about && details.about === inferred.about
  const answers = cleanAnswers({ ...session.answers, ...details, tagline: undefined, ...(guessed ? { about: undefined } : {}), ...own, ...kept, ...(brief.style && own.uiStyle ? { uiStyle: own.uiStyle } : {}) }) as unknown as Record<string, unknown>
  // The theme the sketch wears, unless the owner asked for another look or colour. A direction the studio offered
  // (not a ready-made theme) stays across follow-ups.
  const worn = wornTheme(session.direction)
  const themeId = pickTheme(brief.style, contactId, worn)
  const sketch = (themeId === worn && session.direction ? session.direction : directionOf(themeId)) as DesignDirection
  const kind: RunResult['kind'] = !session.generated_at && freeBudgetLeft(session) >= MIN_FIRST_INR ? 'first' : 'follow_up'
  const keep = !!session.direction && !worn && kind === 'follow_up'
  const spent = async () => Number((await getStudioSessionById(session.id))?.spent_inr ?? 0)

  return runStudioWithModel(outreachModel(), async (): Promise<RunResult> => {
    if (kind === 'first') {
      const { b, p, list } = await funded(session.id, BUDGET_INR.small, async () => {
        const b = await showcaseBrief(answers)
        const p = await planShowcase(b)
        // The first direction the studio offers, steered by the style they named; the ready-made theme if it can't.
        // One direction is enough: it is the one used, and each extra costs a model call's output.
        const list = await directions(b, 1, { ask: brief.style ? `A look like: ${brief.style}` : undefined }).catch(err => {
          if (err instanceof StudioAiDownError) throw err
          return [] as DesignDirection[]
        })
        return { b, p, list }
      })
      const direction = list[0] ?? sketch
      await updateStudioSession(session.id, { answers, brief: b, plan: p, direction, theme: direction.theme, ...(list.length ? { directions: list } : {}) })
      const claimed = await waitFor(() => claimBuild(session.id))
      if (!claimed) return { ok: false, kind, error: 'the studio was busy' }
      await writeFactStats(site.id, factStatsOf(facts, city, siteLanguageCode(brief))).catch(() => {})
      let done = await runShowcaseBuild(claimed, (await getShowcaseById(site.id)) ?? site, quiet)
      const ok = done?.status === 'ready' && !!done.pages?.[SHOWCASE_PAGE_KEY]
      // Deterministic checks (no AI), the same ones the Design QA step runs alone.
      if (ok && done) done = (await checkPage(contactId, site.id, done)).session
      return { ok, kind, spentInr: await spent(), ...(ok ? {} : { error: done?.error ?? 'the generation stopped' }) }
    }
    // The brief again from what is known now; "design this page again" plans the page afresh from it.
    const b = await funded(session.id, BUDGET_INR.small, () => showcaseBrief(answers))
    const direction = keep ? (session.direction as DesignDirection) : sketch
    await updateStudioSession(session.id, { answers, brief: b, direction, theme: direction.theme })
    const claimed = await waitFor(() => claimRebuild(session.id, { allowEmpty: true }))
    if (!claimed) return { ok: false, kind, error: 'the studio was busy' }
    await runPageRebuild(claimed, SHOWCASE_PAGE_KEY, quiet, { run: async (_budget, fn) => ({ result: await funded(claimed.id, SHOWCASE_FREE_CAP_INR(), fn), chargedInr: 0 }) })
    const fresh = await getShowcaseById(site.id)
    if (fresh) await pushPage(fresh, await getStudioSessionById(claimed.id))
    await recordShowcaseGeneration(site.id).catch(err => console.warn('[outreach-build] generation not counted:', errText(err)))
    return { ok: true, kind, spentInr: await spent() }
  })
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
      const f = finishRun(readBuild(c.extra), runId, { ok: r.ok, ms, error: r.error, aiDown }, briefHash(readBrief(c.extra)))
      if (!f) return false
      await writeExtra(tx, contactId, { build: f.next })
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
