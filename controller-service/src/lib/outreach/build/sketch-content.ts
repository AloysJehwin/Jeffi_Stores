import { seedOf, stockPicture, pictureFor, type StockShape } from '@/lib/ai/stock'
import { platformFunding, runPlatformFunded } from '@/lib/ai/billing'
import { getShowcaseById, updateShowcase, type ShowcaseSiteRow } from '@/lib/showcase/store'
import type { ShowcasePagePicture, ShowcaseService } from '@/lib/showcase/types'
import { controlPlanePool } from '@/lib/tenant-registry'
import { syncShowcaseStudio } from '@controller/lib/showcase-builder/studio'
import { applyTheme } from '@controller/lib/site-studio/themes'
import { buildRunning, getStudioSession } from '@controller/lib/site-studio/sessions'
import { outreachPool } from '../db'
import { businessWith, siteLanguage, type InferredBrief, type StoredBrief } from './brief'
import { factStatsOf, isFactStat, mergeStats, type BuildFacts } from './facts'
import { pickTheme, wornTheme } from './sketch'
import { clashes, categoryName, deriveProfession, kindText, photoQueries, sketchCopy, statLine } from './sketch-copy'

// What makes the sketch look finished while the call goes on: clean copy, services and numbers from what the owner
// said (sketch-copy.ts), and photos for the picture slots: stock first (stockPicture), then, for a slot stock left empty,
// a mood picture made at draft quality (pictureFor's ai option, like the studio's showcasePictures). Generation is paid
// by the platform (runPlatformFunded 'outreach' -> ai_usage wallet_ref 'platform:outreach'), at most AI_PICTURE_CAP per
// site ever (the count is saved on the contact before generating, so retries and restarts never make more), and stops
// at the first error. All in the background within hard time budgets, once per site. Call it only while the site is
// still the sketch (no full design built or running). Its pictures are marked `sketch`: the full build replaces them
// with pictures from the brief's art direction (starter.ts).

const PHOTO_BUDGET_MS = 6000
/** Hero, story (a portrait slot), then two more for the full design's galleries. */
const SLOTS: StockShape[] = ['hero', 'story', 'landscape', 'landscape']
const RETRY_AFTER_MS = 60_000
const MAX_TRIES = 2

export const AI_PICTURE_CAP = 3
/** Generation takes 10-40 s each, one after another; whatever is made when this ends is kept. */
export const AI_BUDGET_MS = 120_000
/** Platform spend ceiling for one sketch's pictures (₹; a draft picture costs well under ₹2). */
export const AI_BUDGET_INR = 15
export const AI_FEATURE = 'outreach_sketch_image'
/** Per slot (hero, story, gallery): what the mood picture shows and its size. */
const AI_SLOTS = [
  { scene: 'the place and its atmosphere, wide', width: 1344, height: 768 },
  { scene: 'a close detail of the craft: tools, materials and textures', width: 768, height: 1024 },
  { scene: 'the setting where clients enjoy the result, calm and inviting', width: 1024, height: 768 },
]

const photos = new Map<string, { tries: number; at: number; running: boolean }>()

const errText = (err: unknown) => ((err as Error)?.message || 'unknown error').slice(0, 300)

interface AiState {
  n: number
  failed: boolean
}

/** The contact's saved AI picture count and failure (extra.sketchAi); null when it cannot be read (then no AI). */
async function readAiState(contactId: string): Promise<AiState | null> {
  try {
    const r = await outreachPool().query(`SELECT extra->'sketchAi' AS s FROM outreach_contacts WHERE id = $1`, [contactId])
    if (!r.rows[0]) return null
    const s = r.rows[0].s as Partial<AiState> | null
    return { n: Math.max(0, Number(s?.n) || 0), failed: s?.failed === true }
  } catch {
    return null
  }
}

const saveAiState = (contactId: string, s: AiState) =>
  outreachPool().query(`UPDATE outreach_contacts SET extra = jsonb_set(COALESCE(extra, '{}'::jsonb), '{sketchAi}', $2::jsonb) WHERE id = $1`, [contactId, JSON.stringify(s)])

/** Saves over what this run wrote before (nothing, or its stock list), never over pictures a design or the owner wrote since. */
async function savePictures(siteId: string, prior: ShowcasePagePicture[], pictures: ShowcasePagePicture[]): Promise<void> {
  if (!pictures.length) return
  const pool = controlPlanePool()
  if (!prior.length) {
    await pool.query(
      `UPDATE showcase_sites SET content = COALESCE(content, '{}'::jsonb) || jsonb_build_object('pictures', $2::jsonb), updated_at = now()
       WHERE id = $1 AND (CASE WHEN jsonb_typeof(content->'pictures') = 'array' THEN jsonb_array_length(content->'pictures') ELSE 0 END) = 0`,
      [siteId, JSON.stringify(pictures)]
    )
    return
  }
  await pool.query(
    `UPDATE showcase_sites SET content = COALESCE(content, '{}'::jsonb) || jsonb_build_object('pictures', $2::jsonb), updated_at = now()
     WHERE id = $1 AND content->'pictures' = $3::jsonb`,
    [siteId, JSON.stringify(pictures), JSON.stringify(prior)]
  )
}

async function within<T>(work: Promise<T>, ms: number): Promise<{ value: T | null; late: boolean }> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const out = await Promise.race([work.then(value => ({ value, late: false })), new Promise<{ value: null; late: boolean }>(resolve => (timer = setTimeout(() => resolve({ value: null, late: true }), Math.max(0, ms))))])
  if (timer) clearTimeout(timer)
  return out
}

/** Mood pictures for the slots stock left empty, one after another, up to what the site's cap allows; stops at the first error. */
async function generatePictures(contactId: string, siteId: string, kind: string, city: string | null | undefined, missing: number[], got: (ShowcasePagePicture | null)[]): Promise<void> {
  const state = await readAiState(contactId)
  if (!state || state.failed) return
  const todo = missing.filter(i => i < AI_SLOTS.length).slice(0, Math.max(0, AI_PICTURE_CAP - state.n))
  if (!todo.length) return
  // Counted before any call, so a crash or a retry never generates them again.
  await saveAiState(contactId, { n: state.n + todo.length, failed: false })
  const deadline = Date.now() + AI_BUDGET_MS
  const where = city ? `${city}, India` : 'India'
  await runPlatformFunded('outreach', AI_BUDGET_INR, async () => {
    for (const i of todo) {
      const left = deadline - Date.now()
      if (left <= 0) return
      const slot = AI_SLOTS[i]
      try {
        const { value, late } = await within(
          pictureFor({
            stock: null,
            ai: {
              prompt: `A mood photograph for the website of a ${kind} in ${where}: ${slot.scene}. No people's faces, no text, no logos, no brand names, no watermarks.`,
              negativePrompt: 'text, letters, watermark, logo, brand, faces, people, distorted hands',
              width: slot.width,
              height: slot.height,
              feature: AI_FEATURE,
              quality: 'draft',
              ref: `outreach-sketch:${siteId}`,
              skipGallery: true,
            },
            aiAllowed: () => (platformFunding()?.remainingInr ?? 0) > 0,
          }),
          left
        )
        if (late) return
        if (value && !got[i]) got[i] = { image: value.url, ai: true, sketch: true }
      } catch (err) {
        console.warn(`[outreach-build] sketch picture not generated for ${siteId}: ${errText(err)}`)
        await saveAiState(contactId, { n: state.n + todo.length, failed: true }).catch(() => {})
        return
      }
    }
  })
}

/**
 * One stock search per slot in parallel, whatever is found when the budget ends is kept and saved at once (only into an
 * empty list); then the AI fallback fills the slots stock left empty and the whole list is saved again.
 */
export async function fetchPhotos(siteId: string, plan: string[][], ctx: { contactId: string; kind: string; city?: string | null }): Promise<void> {
  const used = new Set<string>()
  const seed = seedOf(siteId)
  const got: (ShowcasePagePicture | null)[] = SLOTS.map(() => null)
  const work = Promise.all(
    SLOTS.map(async (shape, i) => {
      const p = await stockPicture({ queries: plan[i] ?? plan[0], shape, seed, used, skipGallery: true, noPeople: true, onTopic: true }).catch(() => null)
      if (p?.credit) got[i] = { image: p.url, ...(p.alt ? { alt: p.alt.slice(0, 120) } : {}), credit: p.credit, sketch: true }
    })
  )
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([work, new Promise<void>(resolve => (timer = setTimeout(resolve, PHOTO_BUDGET_MS)))])
  if (timer) clearTimeout(timer)
  const list = () => got.filter((p): p is ShowcasePagePicture => !!p)
  const stock = list()
  await savePictures(siteId, [], stock)
  // Gaps in the first slots (hero, story, gallery) get a made picture.
  const missing = AI_SLOTS.map((_, i) => i).filter(i => !got[i])
  if (!missing.length) return
  await generatePictures(ctx.contactId, siteId, ctx.kind, ctx.city, missing, got).catch(err => console.warn(`[outreach-build] sketch pictures not generated for ${siteId}: ${errText(err)}`))
  const all = list()
  if (all.length > stock.length) await savePictures(siteId, stock, all)
}

/** Drops pictures the sketch searched for itself (never a design's or the owner's), so the next fill looks again. */
export async function dropSketchPhotos(siteId: string): Promise<void> {
  photos.delete(siteId)
  await controlPlanePool().query(
    `UPDATE showcase_sites SET content = content - 'pictures', updated_at = now()
     WHERE id = $1 AND jsonb_typeof(content->'pictures') = 'array'
       AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(content->'pictures') p WHERE COALESCE(p->>'sketch', '') <> 'true')`,
    [siteId]
  )
}

function startPhotos(site: ShowcaseSiteRow, plan: string[][], ctx: { contactId: string; kind: string; city?: string | null }): void {
  if (site.content.pictures?.length) return
  const st = photos.get(site.id) ?? { tries: 0, at: 0, running: false }
  if (st.running || st.tries >= MAX_TRIES || (st.tries > 0 && Date.now() - st.at < RETRY_AFTER_MS)) return
  if (photos.size > 1000) photos.clear()
  photos.set(site.id, { tries: st.tries + 1, at: Date.now(), running: true })
  void fetchPhotos(site.id, plan, ctx)
    .catch(err => console.warn(`[outreach-build] sketch photos not added for ${site.id}: ${errText(err)}`))
    .finally(() => {
      const s = photos.get(site.id)
      if (s) s.running = false
    })
}

/** The business in a few words for a mood picture: the category unless it names another kind than what they said. */
function kindName(category: string | null | undefined, what: string | undefined): string {
  const cat = categoryName(category)
  const derived = deriveProfession(what ?? '')
  return ((clashes(cat, what) ? derived : cat || derived) || 'local business').toLowerCase()
}

/**
 * The sketch's service titles, each with the description the call's check gave it (else the one a build gave it), then
 * the check's other offerings (all `ai`).
 */
function servicesWith(titles: string[], inferred: InferredBrief, have: ShowcaseService[]): ShowcaseService[] {
  const more = inferred.offerings ?? []
  const key = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  const own = titles.map(title => {
    const d = more.find(o => key(o.title) === key(title))?.description ?? have.find(s => key(s.title) === key(title))?.description
    return { title, ...(d ? { description: d } : {}), ai: true }
  })
  const extra = more.filter(o => !titles.some(t => key(t) === key(o.title))).map(o => ({ title: o.title, ...(o.description ? { description: o.description } : {}), ai: true }))
  return [...own, ...extra].slice(0, 8)
}

/**
 * Fills the sketch from the brief: the details (profession from the contact's category, tidy tagline and about),
 * services and numbers, the studio's answers, a theme that suits the kind of business when no look was named, and,
 * in the background, photos (stock, else made). Quiet on any failure of the photos; the rest throws as its store calls do.
 */
export async function fillSketch(site: ShowcaseSiteRow, brief: StoredBrief, contact: { id: string; category: string | null; city: string | null; inferred?: InferredBrief }, facts: BuildFacts = {}, opts: { photos?: boolean } = {}): Promise<void> {
  const inferred = contact.inferred ?? {}
  const copy0 = sketchCopy(brief, { category: contact.category, city: contact.city ?? site.business.city, english: siteLanguage(brief) === null })
  // The listing's real numbers lead the numbers band; the highlights' own follow.
  const copy = { ...copy0, stats: mergeStats(factStatsOf(facts, contact.city ?? site.business.city), copy0.stats) }
  let fresh = site
  const business = businessWith(site.business, brief, contact.category ?? null, inferred)
  if (JSON.stringify(business) !== JSON.stringify(site.business)) fresh = (await updateShowcase(site.id, { business })) ?? site

  // No look named: the palette that suits the kind of business (a look they name is applied by updateSketch).
  let session = await getStudioSession(fresh.ownerId, 'showcase', fresh.id)
  let worn = session ? wornTheme(session.direction) : null
  if (session && !brief.style && !buildRunning(session)) {
    const want = pickTheme(null, contact.id, worn, kindText(contact.category, brief.whatTheyDo))
    if (want !== worn && (await applyTheme(session, want, { replace: true })).ok) {
      worn = want
      session = (await getStudioSession(fresh.ownerId, 'showcase', fresh.id)) ?? session
    }
  }

  // Services only over empty or earlier suggested ones (never the owner's); numbers where the theme draws them, else as lines.
  // Brutalist has no numbers section, so there they read as service lines; elsewhere the numbers band shows them.
  const statsShown = !worn?.startsWith('brutalist.')
  const titles = [...copy.services, ...(statsShown ? [] : copy.stats.map(statLine))].slice(0, 8)
  const have = fresh.content.services ?? []
  const services = servicesWith(titles, inferred, have)
  const patch: Record<string, unknown> = {}
  if (services.length && have.every(s => s.ai) && JSON.stringify(have) !== JSON.stringify(services)) patch.services = services
  // Numbers the listing gave go once its facts are dropped (another business or trade was said): the sketch's own only.
  const stats = fresh.content.stats ?? []
  if ((copy.stats.length || stats.some(isFactStat)) && JSON.stringify(stats) !== JSON.stringify(copy.stats)) patch.stats = copy.stats
  if (Object.keys(patch).length) {
    await controlPlanePool().query(`UPDATE showcase_sites SET content = COALESCE(content, '{}'::jsonb) || $2::jsonb, updated_at = now() WHERE id = $1`, [fresh.id, JSON.stringify(patch)])
    fresh = (await getShowcaseById(fresh.id)) ?? fresh
  }
  if (session) await syncShowcaseStudio(session, fresh).catch(err => console.warn(`[outreach-build] sketch studio not synced for ${fresh.id}: ${errText(err)}`))

  // `photos: false` leaves them to the Find pictures step (findPhotos).
  if (opts.photos === false) return
  const plan = photoQueries(contact.category, brief.whatTheyDo)
  const kind = kindName(contact.category, brief.whatTheyDo)
  if (plan) startPhotos(fresh, plan, { contactId: contact.id, kind, city: contact.city ?? fresh.business.city })
}

/** The photos fillSketch starts in the background, awaited (stock, then made ones). False when the site already has pictures or the business gives nothing to search for. */
export async function findPhotos(site: ShowcaseSiteRow, brief: StoredBrief, contact: { id: string; category: string | null; city: string | null }): Promise<boolean> {
  if (site.content.pictures?.length) return false
  const plan = photoQueries(contact.category, brief.whatTheyDo)
  if (!plan) return false
  const kind = kindName(contact.category, brief.whatTheyDo)
  await fetchPhotos(site.id, plan, { contactId: contact.id, kind, city: contact.city ?? site.business.city })
  return true
}
