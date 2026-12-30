import { seedOf, stockPicture, pictureFor, type StockShape } from '@/lib/ai/stock'
import { platformFunding } from '@/lib/ai/billing'
import { getShowcaseById, updateShowcase, type ShowcaseSiteRow } from '@/lib/showcase/store'
import { SHOWCASE_PAGE_KEY, type ShowcaseBusiness, type ShowcaseContent, type ShowcaseFaq, type ShowcasePagePicture, type ShowcaseService } from '@/lib/showcase/types'
import { bareFaqs, starterFaqs } from '@/lib/showcase/starter'
import { controlPlanePool } from '@/lib/tenant-registry'
import { BUILD_STEP_INR, buildLeftOf, siteFunded } from '@controller/lib/showcase-builder/budget'
import { recipeOf } from '@controller/lib/showcase-builder/design'
import { firstDesign } from '@controller/lib/showcase-builder/pick'
import { syncShowcaseStudio } from '@controller/lib/showcase-builder/studio'
import { getStudioSession } from '@controller/lib/site-studio/sessions'
import { outreachPool } from '../db'
import { businessWith, siteLanguageCode, type InferredBrief, type StoredBrief } from './brief'
import { factStatsOf, isFactStat, mergeStats, ownStatsIn, writeFactStats, writeReviews, type BuildFacts } from './facts'
import { redraw } from './site-queue'
import { wornTheme } from './sketch'
import { clashes, categoryName, deriveProfession, photoQueries, sketchCopy, statLine } from './sketch-copy'
import { kindInWords } from '@/lib/site/themes/showcase/trades'

// What makes the sketch look finished while the call goes on: clean copy, services and numbers from what the owner said
// (sketch-copy.ts), and pictures nothing waits for. Each place is searched in the stock libraries (two searches at a time), then gets a mood
// picture made at draft quality, then a stock photo from another place's search; each is saved as it lands, so an open
// preview shows it at once, and the worn design is drawn again for them in its turn (site-queue.ts). Making draws on the site's one
// budget (showcase-builder/budget.ts), at most AI_PICTURE_CAP per site ever, counted on the contact first so restarts
// never make more. Call it only while the site is still the sketch: its pictures are marked `sketch`.

/** One place's stock search with its copy to our bucket; a later one still counts while the place is empty. */
export const STOCK_LIMIT_MS = 6000
/** Hero, story (a portrait slot), then two more for the full design's galleries. */
const SLOTS: StockShape[] = ['hero', 'story', 'landscape', 'landscape']
/** Also longer than a search goes without a save: its limits add up to 52 s. */
const RETRY_AFTER_MS = 60_000
const MAX_TRIES = 2
/** One site's stock searches at once: the libraries refuse a burst (429), so a place waits for its turn. */
export const STOCK_AT_ONCE = 2

export const AI_PICTURE_CAP = 3
/** Making a picture takes 10-40 s; they are made side by side. */
export const AI_LIMIT_MS = 40_000
export const AI_FEATURE = 'outreach_sketch_image'
/** Per slot (hero, story, gallery): what the mood picture shows and its size. */
const AI_SLOTS = [
  { scene: 'what such a business offers, neatly arranged, wide', width: 1344, height: 768 },
  { scene: 'a close detail of the craft: tools, materials and textures', width: 768, height: 1024 },
  { scene: 'the finished result, calm and inviting', width: 1024, height: 768 },
]

/** A made picture's description: its subject, never the business, which it does not show. */
export const madeAlt = (subject: string) => {
  const s = subject.split(',')[0].trim()
  return (s[0]?.toUpperCase() ?? '') + s.slice(1)
}

const errText = (err: unknown) => ((err as Error)?.message || 'unknown error').slice(0, 300)

// A site with no contact (the portal) counts its made pictures here; its budget is the hard limit across restarts.
const madeHere = new Map<string, number>()

/** Counts one picture against the site's cap (extra.sketchAi on the contact) before it is made; false when none is left, or it cannot be counted. */
async function countMade(contactId: string | null, siteId: string): Promise<boolean> {
  if (!contactId) {
    const n = madeHere.get(siteId) ?? 0
    if (n >= AI_PICTURE_CAP) return false
    if (madeHere.size > 1000) madeHere.clear()
    madeHere.set(siteId, n + 1)
    return true
  }
  try {
    const r = await outreachPool().query(
      `UPDATE outreach_contacts SET extra = jsonb_set(COALESCE(extra, '{}'::jsonb), '{sketchAi}', jsonb_build_object('n', COALESCE((extra->'sketchAi'->>'n')::int, 0) + 1))
       WHERE id = $1 AND COALESCE((extra->'sketchAi'->>'n')::int, 0) < $2 RETURNING id`,
      [contactId, AI_PICTURE_CAP]
    )
    return r.rows.length > 0
  } catch {
    return false
  }
}

type Stored = ShowcasePagePicture[] | null

const storedPictures = async (siteId: string): Promise<Stored> =>
  (await controlPlanePool().query(`SELECT content->'pictures' AS pictures FROM showcase_sites WHERE id = $1`, [siteId])).rows[0]?.pictures ?? null

/**
 * Saves over exactly what this search knows is stored; false when a design, the owner or a newer search wrote since.
 * While `more` are to come `picturesAt` stands beside the list, so one whose process died is seen (leftHalf).
 */
async function savePictures(siteId: string, prior: Stored, pictures: ShowcasePagePicture[], more: boolean): Promise<boolean> {
  const r = await controlPlanePool().query(
    `UPDATE showcase_sites SET content = (COALESCE(content, '{}'::jsonb) - 'picturesAt') || jsonb_build_object('pictures', $2::jsonb)
            || CASE WHEN $4::boolean THEN jsonb_build_object('picturesAt', now()) ELSE '{}'::jsonb END, updated_at = now()
     WHERE id = $1 AND content->'pictures' IS NOT DISTINCT FROM $3::jsonb RETURNING id`,
    [siteId, JSON.stringify(pictures), prior && JSON.stringify(prior), more]
  )
  return r.rows.length > 0
}

/** A sketch's list whose search stopped without ending (a restart): places are still empty. */
function leftHalf(content: ShowcaseContent): boolean {
  const at = Date.parse(String((content as { picturesAt?: unknown }).picturesAt))
  return at < Date.now() - RETRY_AFTER_MS && !!content.pictures?.every(p => p.sketch)
}

/** Runs each fn once fewer than `n` run; a finished one hands its turn on. */
function turns(n: number) {
  let running = 0
  const queued: (() => void)[] = []
  return async <T>(fn: () => Promise<T>): Promise<T> => {
    if (running < n) running++
    else await new Promise<void>(go => queued.push(go))
    try {
      return await fn()
    } finally {
      const next = queued.shift()
      if (next) next()
      else running--
    }
  }
}

/** Waits for `work`, but no longer than `ms`. */
async function within(work: Promise<unknown>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([work, new Promise<void>(resolve => (timer = setTimeout(resolve, ms)))]).finally(() => clearTimeout(timer))
}

/** The pictures so far. One past an empty place names its own (`at`), so it does not move when that place is filled; at the end no place is held. */
function placed(got: (ShowcasePagePicture | null)[], last: boolean): ShowcasePagePicture[] {
  const gap = got.indexOf(null)
  return got.flatMap((p, i) => (p ? [!last && gap >= 0 && i > gap ? { ...p, at: i } : p] : []))
}

export interface PictureSearch {
  /** The stock searches have ended, in STOCK_LIMIT_MS at most. */
  stock: Promise<void>
  /** Every place has its picture, or gets none. */
  done: Promise<void>
  /** How many places are still empty. */
  empty: () => number
  /** From here on it saves and makes nothing. */
  stop: () => void
}

const imagesOf = (list: Stored) => JSON.stringify((list ?? []).map(p => p.image))

/** Fills the sketch's picture places side by side, each on its own time limits, saving every picture as it lands. `have`: a list left half full, whose other places are filled. */
export function searchPictures(siteId: string, plan: string[][], ctx: { contactId: string | null; kind: string; city?: string | null; subjects?: readonly string[] }, have: ShowcasePagePicture[] = []): PictureSearch {
  const warn = (what: string) => (err: unknown) => console.warn(`[outreach-build] sketch ${what} for ${siteId}: ${errText(err)}`)
  const got: (ShowcasePagePicture | null)[] = SLOTS.map(() => null)
  const used = new Set<string>()
  have.forEach((p, i) => {
    got[p.at ?? i] = { ...p, at: undefined }
    // Its photos are not picked again: copyStock keeps them at stock/<library>-<id>.
    const photo = /\/stock\/([a-z]+)-(\w+)\./.exec(p.image)
    if (photo) used.add(`${photo[1]}:${photo[2]}`)
  })
  const seed = seedOf(siteId)
  const inTurn = turns(STOCK_AT_ONCE)
  // One save at a time, each over what the last one wrote. Once the list is another's, nothing more is saved or made.
  let prior: Stored = null
  let going = have.length > 0
  let taken = false
  let ended = false
  let saves = storedPictures(siteId)
    .then(p => {
      prior = p
      if (imagesOf(p) !== imagesOf(have)) taken = true
    })
    .catch(warn('pictures not read'))
  const save = () =>
    (saves = saves
      .then(async () => {
        const more = !ended && got.includes(null)
        const next = placed(got, !more)
        if (taken || !next.length || (more === going && JSON.stringify(next) === JSON.stringify(prior))) return
        if (!(await savePictures(siteId, prior, next, more))) taken = true
        prior = next
        going = more
      })
      .catch(warn('pictures not saved')))
  const put = async (i: number, p: ShowcasePagePicture) => {
    if (got[i]) return
    got[i] = p
    await save()
  }

  const find = (i: number, queries: string[]) =>
    within(
      inTurn(() => stockPicture({ queries, shape: SLOTS[i], seed, used, skipGallery: true, noPeople: true, onTopic: true }))
        .then(p => (p?.credit ? put(i, { image: p.url, ...(p.alt ? { alt: p.alt.slice(0, 120) } : {}), credit: p.credit, sketch: true }) : undefined))
        .catch(warn('photo not found')),
      STOCK_LIMIT_MS
    )

  const where = ctx.city ? `${ctx.city}, India` : 'India'
  const funds = () => (platformFunding()?.remainingInr ?? 0) > 0
  const make = async (i: number) => {
    const slot = AI_SLOTS[i]
    // Counted only while the site's budget can pay for it.
    if (!slot || taken || !funds() || !(await countMade(ctx.contactId, siteId))) return
    const subject = ctx.subjects?.[i] ?? slot.scene
    const picture = pictureFor({
      stock: null,
      ai: {
        prompt: `A photograph for the website of a ${ctx.kind} in ${where}: ${subject}. No people's faces, no text, no logos, no brand names, no watermarks.`,
        negativePrompt: 'text, letters, watermark, logo, brand, faces, people, distorted hands',
        width: slot.width,
        height: slot.height,
        feature: AI_FEATURE,
        // The opening's picture at standard quality (about Rs 3), the others at draft (about Rs 0.70).
        quality: i === 0 ? 'standard' : 'draft',
        ref: `outreach-sketch:${siteId}`,
        skipGallery: true,
      },
      aiAllowed: funds,
    })
    await within(picture.then(p => (p ? put(i, { image: p.url, alt: madeAlt(subject).slice(0, 120), ai: true, sketch: true }) : undefined)).catch(warn('picture not made')), AI_LIMIT_MS)
  }

  const first = SLOTS.map((_, i) => (got[i] ? Promise.resolve() : find(i, plan[i] ?? plan[0])))
  const rest = onSiteBudget(siteId, () =>
    Promise.all(
      first.map(async (own, i) => {
        await own
        if (!got[i]) await make(i)
        // Then the other places' words, in turn; a place still empty shows the design's shapes.
        if (!got[i] && !taken) await find(i, plan.flatMap((q, j) => (j === i ? [] : q)))
      })
    )
  )
  return {
    stock: Promise.all(first).then(() => saves),
    done: rest.catch(warn('pictures not found')).then(() => {
      ended = true
      return save()
    }),
    empty: () => got.filter(p => !p).length,
    stop: () => {
      taken = true
    },
  }
}

/** fn on what is left of the build's limit (made pictures at most BUILD_STEP_INR.pictures); with none left it runs unfunded, so the places take stock photos only. */
async function onSiteBudget<T>(siteId: string, fn: () => Promise<T>): Promise<T> {
  const site = await getShowcaseById(siteId).catch(() => null)
  const session = site ? await getStudioSession(site.ownerId, 'showcase', site.id).catch(() => null) : null
  return site && buildLeftOf(session) > 0 ? siteFunded(site, fn, BUILD_STEP_INR.pictures, { build: true }) : fn()
}

/** The searches of this process per site: the one under way, and how often the same thing was looked for. */
const searches = new Map<string, { key: string; tries: number; at: number; now: PictureSearch | null }>()

/**
 * Drops pictures the sketch searched for itself (never a design's or the owner's), so the next fill looks again. An
 * empty list is left behind even where there was none: a search still under way for the old trade then saves nothing.
 */
export async function dropSketchPhotos(siteId: string): Promise<void> {
  searches.get(siteId)?.now?.stop()
  searches.delete(siteId)
  await controlPlanePool().query(
    `UPDATE showcase_sites SET content = COALESCE(content, '{}'::jsonb) || '{"pictures": []}'::jsonb, updated_at = now()
     WHERE id = $1
       AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(content->'pictures') = 'array' THEN content->'pictures' ELSE '[]'::jsonb END) p WHERE COALESCE(p->>'sketch', '') <> 'true')`,
    [siteId]
  )
}

type PictureContact = { id: string | null; category: string | null; city: string | null }

/** Starts looking for the sketch's pictures, or gives the search under way. Null when it has them, there is nothing to look for, or (unless `again`) this was just tried. */
export function startPictures(site: ShowcaseSiteRow, brief: StoredBrief, contact: PictureContact, again = false): PictureSearch | null {
  const have = site.content.pictures ?? []
  if (have.length && !leftHalf(site.content)) return null
  const plan = photoQueries(contact.category, brief.whatTheyDo)
  if (!plan) return null
  const was = searches.get(site.id)
  if (was?.now) return was.now
  const key = JSON.stringify(plan)
  const tries = was?.key === key ? was.tries : 0
  if (!again && tries && (tries >= MAX_TRIES || Date.now() - was!.at < RETRY_AFTER_MS)) return null
  if (searches.size > 1000) searches.clear()
  const kind = kindInWords(brief.whatTheyDo) ?? kindInWords(categoryName(contact.category))
  const now = searchPictures(site.id, plan, { contactId: contact.id, kind: kindName(contact.category, brief.whatTheyDo), city: contact.city ?? site.business.city, subjects: kind?.subjects }, have)
  const mine = { key, tries: tries + 1, at: Date.now(), now: now as PictureSearch | null }
  searches.set(site.id, mine)
  void now.done.finally(() => (mine.now = null))
  // The page takes the pictures in the versions that show them: once the stock ones are in, again at the end.
  void now.stock.then(() => redraw(site.id)).then(() => now.done).then(() => redraw(site.id)).catch(err => console.warn(`[outreach-build] page not drawn again with its pictures for ${site.id}: ${errText(err)}`))
  return now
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
 * in the background, pictures. Quiet on any failure of those; the rest throws as its store calls do.
 */
export async function fillSketch(site: ShowcaseSiteRow, brief: StoredBrief, contact: { id: string; category: string | null; city: string | null; inferred?: InferredBrief }, facts: BuildFacts = {}, opts: { photos?: boolean } = {}): Promise<void> {
  const inferred = contact.inferred ?? {}
  const language = siteLanguageCode(brief)
  const copy0 = sketchCopy(brief, { category: contact.category, city: contact.city ?? site.business.city, english: !language })
  // The listing's real numbers lead the numbers band; the highlights' own follow.
  const copy = { ...copy0, stats: mergeStats(factStatsOf(facts, contact.city ?? site.business.city, language), ownStatsIn(copy0.stats, language)) }
  let fresh = site
  const business = businessWith(site.business, brief, contact.category ?? null, inferred)
  if (JSON.stringify(business) !== JSON.stringify(site.business)) fresh = (await updateShowcase(site.id, { business })) ?? site

  // The design worn is the one they saw through the link and stays; only a studio that never got one takes its first here.
  let session = await getStudioSession(fresh.ownerId, 'showcase', fresh.id)
  if (session && !session.pages?.[SHOWCASE_PAGE_KEY]) {
    const r = await firstDesign(fresh, { wish: brief.style }).catch(err => (console.warn(`[outreach-build] no design for ${fresh.id}: ${errText(err)}`), null))
    if (r?.ok) session = r.session
  }

  // Services only over empty or earlier suggested ones (never the owner's). The numbers show in a numbers section; only
  // an older theme page without one (brutalist) reads them as service lines.
  const recipe = recipeOf(session)
  const worn = recipe ? null : session ? wornTheme(session.direction) : null
  const statsShown = !!recipe || !worn?.startsWith('brutalist.')
  // What was noted on the call is English: on a site in another language the check's offerings stand for it. The start
  // form's services lead.
  const said = language && inferred.offerings?.length ? [] : copy.services
  const named = [...(facts.services ?? []), ...said.filter(t => !facts.services?.some(f => f.toLowerCase() === t.toLowerCase()))]
  const titles = [...named, ...(statsShown ? [] : copy.stats.map(statLine))].slice(0, 8)
  const have = fresh.content.services ?? []
  const services = servicesWith(titles, inferred, have)
  const patch: Record<string, unknown> = {}
  if (services.length && have.every(s => s.ai) && JSON.stringify(have) !== JSON.stringify(services)) patch.services = services
  // Numbers the listing gave go once its facts are dropped (another business or trade was said): the sketch's own only.
  const stats = fresh.content.stats ?? []
  if ((copy.stats.length || stats.some(isFactStat)) && JSON.stringify(stats) !== JSON.stringify(copy.stats)) patch.stats = copy.stats
  // Reviews pasted on the start form, on a site that has none yet (never over the owner's).
  if (facts.reviews?.length && !fresh.content.reviews?.length) patch.reviews = facts.reviews
  // The questions every business gets follow the ways to reach it; English, so off a site in another language.
  const faqs = fresh.content.faqs ?? []
  const want = language ? [] : starterFaqs(fresh.business)
  if ((!faqs.length || bareFaqs(faqs)) && JSON.stringify(want) !== JSON.stringify(faqs)) patch.faqs = want
  if (Object.keys(patch).length) {
    await controlPlanePool().query(`UPDATE showcase_sites SET content = COALESCE(content, '{}'::jsonb) || $2::jsonb, updated_at = now() WHERE id = $1`, [fresh.id, JSON.stringify(patch)])
    fresh = (await getShowcaseById(fresh.id)) ?? fresh
  }
  if (session) await syncShowcaseStudio(session, fresh).catch(err => console.warn(`[outreach-build] sketch studio not synced for ${fresh.id}: ${errText(err)}`))
  // Not waited for: a detail said as a change fills the sketch from inside that change's turn.
  if (recipe) void redraw(fresh.id)

  // `photos: false` leaves them to the Find pictures step (findPhotos).
  if (opts.photos !== false) startPictures(fresh, brief, contact)
}

/**
 * What the first link shows at once on a site not designed yet, without AI: the listing's numbers ("4.6★ on Google"),
 * the reviews pasted on the start form and, on an English site, the questions every business gets. Each only where the
 * site has none; quiet on any failure.
 */
export async function writeFirstLink(siteId: string, business: ShowcaseBusiness, facts: BuildFacts, city: string | null, language: string | null): Promise<void> {
  await writeFactStats(siteId, factStatsOf(facts, city || business.city, language)).catch(() => {})
  await writeReviews(siteId, facts.reviews).catch(() => {})
  if (!language) await writeFaqs(siteId, starterFaqs(business)).catch(() => {})
}

async function writeFaqs(siteId: string, faqs: ShowcaseFaq[]): Promise<void> {
  await controlPlanePool().query(
    `UPDATE showcase_sites SET content = COALESCE(content, '{}'::jsonb) || jsonb_build_object('faqs', $2::jsonb), updated_at = now()
     WHERE id = $1 AND (CASE WHEN jsonb_typeof(content->'faqs') = 'array' THEN jsonb_array_length(content->'faqs') ELSE 0 END) = 0`,
    [siteId, JSON.stringify(faqs)]
  )
}

/** The Find pictures step: waits for the stock photos only. `coming` is how many places are still being filled; those pictures land on the site by themselves. */
export async function findPhotos(site: ShowcaseSiteRow, brief: StoredBrief, contact: PictureContact): Promise<{ searched: boolean; coming: number }> {
  const search = startPictures(site, brief, contact, true)
  if (!search) return { searched: false, coming: 0 }
  await search.stock
  return { searched: true, coming: search.empty() }
}

/**
 * The default pictures of a site that has none, from its own details: the same search as a call's sketch, for a site
 * made in the portal. A search that ends with no picture at all is said loudly, never left silent: the page then
 * shows the design's drawn sign, and the build's checks report it (qa.ts).
 */
export function sitePictures(site: ShowcaseSiteRow): PictureSearch | null {
  const brief = { whatTheyDo: site.business.profession || (site.content.services ?? []).map(s => s.title).join(', ') } as StoredBrief
  const search = startPictures(site, brief, { id: null, category: site.business.profession || site.business.name, city: site.business.city ?? null })
  void search?.done.then(async () => {
    const now = await getShowcaseById(site.id).catch(() => null)
    if (now && !(now.content.pictures ?? []).some(p => p.image)) console.error(`[showcase] site ${site.id} has no picture after its search: stock and made pictures both failed`)
  })
  return search
}
