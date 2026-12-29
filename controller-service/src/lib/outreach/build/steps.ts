import * as build from '../build'
import { getContact } from '../contacts'
import { tradeOf } from '../lead-facts'
import { readBrief, readyToBuild, type OutreachBrief, type StoredBrief } from './brief'
import { readBuild, withContact, writeExtra } from './state'

// The Showcase site build as steps a workflow can run one at a time (infra/docs/plans/WORKFLOW_BUILDER_NODES.md §7). Each reads what
// it needs from the contact (the brief and the build state the earlier steps saved) and keeps its result in
// outreach_contacts.extra.steps, so one step can run again alone. The design itself (planning, the sections, the studio's
// generation) is Compose, which is still one background run in build/run.ts. Heavy modules load inside the functions.

export const STEP_NAMES = ['facts', 'copy', 'pictures', 'compose', 'qa'] as const
export type StepName = (typeof STEP_NAMES)[number]
export type StepRecord = { at: string; ok: boolean } & Record<string, unknown>

const rec = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const errText = (err: unknown) => ((err as Error)?.message || 'unknown error').slice(0, 300)

/** The steps' saved results on the contact (extra.steps). */
export function readSteps(extra: unknown): Partial<Record<StepName, StepRecord>> {
  const raw = rec(rec(extra).steps)
  const out: Partial<Record<StepName, StepRecord>> = {}
  for (const n of STEP_NAMES) {
    const r = rec(raw[n])
    if (typeof r.at === 'string') out[n] = { ...r, at: r.at, ok: r.ok === true }
  }
  return out
}

/** Saves a step's result on the contact under its row lock. Never throws: a result that could not be saved does not stop the step. */
export async function recordStep(contactId: string, name: StepName, ok: boolean, data: Record<string, unknown> = {}, now = new Date()): Promise<void> {
  try {
    await withContact(contactId, async (c, tx) => writeExtra(tx, c.id, { steps: { ...readSteps(c.extra), [name]: { ...data, at: now.toISOString(), ok } } }))
  } catch (err) {
    console.warn(`[outreach-build] step ${name} not saved for ${contactId}: ${errText(err)}`)
  }
}

/** The contact's site, or a refusal that names the step that makes it. */
async function siteOf(contactId: string): Promise<{ contact: Awaited<ReturnType<typeof build.contactOrThrow>>; siteId: string }> {
  const contact = await build.contactOrThrow(contactId)
  if (!contact.showcase_site_id) throw new build.OutreachBuildError('no_site', 'There is no site draft yet: run Business facts first.')
  return { contact, siteId: contact.showcase_site_id }
}

/**
 * Business facts: the draft (when there is none) and the brief and numbers it will be built from, saved without starting
 * the design. `ready` is whether the brief says what the business does, which Compose needs.
 */
export async function runFacts(contactId: string, partial: OutreachBrief, seed: build.BuildSeed): Promise<{ siteId: string | null; ready: boolean; missing: (keyof OutreachBrief)[]; brief: StoredBrief }> {
  const r = await build.mergeBrief(contactId, partial, seed, { hold: true, sketch: false })
  const contact = await getContact(contactId)
  const brief = readBrief(contact?.extra)
  return { siteId: contact?.showcase_site_id ?? null, ready: readyToBuild(brief), missing: r.missing, brief }
}

/** Write copy: the site's tagline, story, services and numbers from the saved brief, without the photos. */
export async function runCopy(contactId: string, seed: build.BuildSeed): Promise<{ siteId: string; tagline: string; about: string; services: number }> {
  const { contact, siteId } = await siteOf(contactId)
  const { getShowcaseById } = await import('@/lib/showcase/store')
  await build.updateSketch(contact, readBrief(contact.extra), readBuild(contact.extra), seed, { photos: false })
  const site = await getShowcaseById(siteId)
  return { siteId, tagline: site?.business.tagline ?? '', about: site?.business.about ?? '', services: site?.content.services?.length ?? 0 }
}

/** Find pictures: waits for the stock photos; the places those left empty (`coming`) are filled in the background. Never throws for a search that came back empty; the count says. */
export async function runPictures(contactId: string): Promise<{ siteId: string; pictures: number; searched: boolean; coming: number }> {
  const { contact, siteId } = await siteOf(contactId)
  const [{ getShowcaseById }, { findPhotos }] = await Promise.all([import('@/lib/showcase/store'), import('./sketch-content')])
  const site = await getShowcaseById(siteId)
  if (!site) throw new build.OutreachBuildError('no_site', 'The site could not be found.')
  const found = await findPhotos(site, readBrief(contact.extra), { id: contact.id, category: tradeOf(contact), city: contact.city }).catch(err => {
    console.warn(`[outreach-build] pictures not found for ${contactId}: ${errText(err)}`)
    return { searched: false, coming: 0 }
  })
  return { siteId, pictures: (await build.sitePictures(siteId, true)) ?? 0, ...found }
}

export interface QaOutcome {
  siteId: string
  /** False when there was no built page to check. */
  checked: boolean
  found: number
  fixed: number
  left: string[]
}

/** Design QA: the deterministic checks (no AI) on the built page; what is safe to fix goes onto the site. A page that is not there is `checked: false`, not an error. */
export async function runQa(contactId: string): Promise<QaOutcome> {
  const { siteId } = await siteOf(contactId)
  const [{ getShowcaseById }, { getStudioSession }, { SHOWCASE_PAGE_KEY }, { checkPage }] = await Promise.all([
    import('@/lib/showcase/store'),
    import('@controller/lib/site-studio/sessions'),
    import('@/lib/showcase/types'),
    import('./run'),
  ])
  const site = await getShowcaseById(siteId)
  const session = site ? await getStudioSession(site.ownerId, 'showcase', site.id) : null
  if (!site || !session?.pages?.[SHOWCASE_PAGE_KEY]) return { siteId, checked: false, found: 0, fixed: 0, left: [] }
  const { report } = await checkPage(contactId, siteId, session)
  return { siteId, checked: !!report, found: report?.found ?? 0, fixed: report?.fixed ?? 0, left: report?.left ?? [] }
}
