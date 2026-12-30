import 'server-only'
import type { PageDoc } from '@jeffi/site-blocks'
import { cleanContent } from '@/lib/showcase/clean'
import { getShowcaseById, updateShowcase, type ShowcaseSiteRow } from '@/lib/showcase/store'
import { SHOWCASE_PAGE_KEY } from '@/lib/showcase/types'
import { freshReading } from '@/lib/showcase/words'
import { pictureViews } from '@/lib/showcase/views'
import { showcaseDesign, versionOf, versionsFor } from '@/lib/site/themes/showcase'
import type { ChangeDone, ChangeMessageKey } from './change-site'
import { businessKind, chooseSection, recipeOf, refitDesign, whatItHas } from './design'
import { photoQuery, pickPhoto, searchPhotos } from './pictures'
import { startShowcaseStudio } from './studio'
import { servicePictures } from './trade-check'
import { SHOWCASE_LIMITS } from '@/lib/showcase/clean'

// A photo wish: a new picture for the page's opening from the free photo libraries, of what they asked to see, else of
// what the business does, never one the page shows already. None found is said as it is. It is done once the page
// shows it at the top: a ready-made design is drawn again with it, in an opening of its look that has a picture when
// its own has none; a custom design without a picture at the top keeps its page, and no photo is looked for.

const TRIES = 6
const LABEL = 'the opening photo'

const answer = (ok: boolean, said: string, key: ChangeMessageKey, values?: Record<string, string>): ChangeDone => ({ what: 'photo', label: LABEL, ok, said, message: values ? { key, values } : { key } })

/** The answer marked `drawn` when the page was drawn again. */
export const drawnIf = (d: ChangeDone, drawn: boolean): ChangeDone => (drawn ? { ...d, drawn: true } : d)

/** A page's sections as their sources (the block's own, else its ready-made version's), in order. */
export const pageSources = (page: PageDoc | undefined): string[] =>
  (page?.order ?? []).map(id => {
    const block = page!.blocks[id]
    const source = (block?.props as { source?: unknown } | undefined)?.source
    return typeof source === 'string' ? source : (versionOf(block)?.source ?? '')
  })

// The page's pictures a section draws: <BusinessPicture index={n}>, the opening photo (0) when it names none.
const picturesIn = (source: string) => [...source.matchAll(/<BusinessPicture\b([^>]*)>/g)].map(m => Number(/\bindex=\{\s*(\d+)\s*\}/.exec(m[1])?.[1] ?? 0))
const showsTop = (source: string) => picturesIn(source).includes(0)
const showsWork = (source: string) => /<Work\b/.test(source)
const pageShowsTop = (page: PageDoc | undefined) => pageSources(page).some(showsTop)

/** Whether the site's page shows this picture: as its logo, in one of the page's picture places or among the work photos. */
export function pageShows(site: Pick<ShowcaseSiteRow, 'page' | 'business' | 'content'>, image: string): boolean {
  const sources = pageSources(site.page ?? undefined)
  if (site.business.logo === image) return sources.some(s => /\blogo\b/i.test(s))
  const at = pictureViews(site.content).findIndex(p => p.image === image)
  if (at >= 0 && sources.some(s => picturesIn(s).includes(at))) return true
  return site.content.work.some(w => w.image === image) && sources.some(showsWork)
}

/**
 * The page drawn again now that the site has the picture, so a version needing one fits. When it still has no place for
 * it, the first version of `kind` in its look that has one and that the site can fill comes in; a kind they took out
 * stays out.
 */
export async function drawWithPicture(site: ShowcaseSiteRow, kind: 'opening' | 'work'): Promise<{ shown: boolean; drawn: boolean }> {
  const place = kind === 'opening' ? showsTop : showsWork
  const drawn = await refitDesign(site)
  const session = await startShowcaseStudio(site.ownerId, site)
  if (pageSources(session.pages?.[SHOWCASE_PAGE_KEY]).some(place)) return { shown: true, drawn }
  const recipe = recipeOf(session)
  const design = recipe && !recipe.hide?.includes(kind) ? showcaseDesign(recipe.id) : null
  const other = design ? versionsFor(design.look, kind, whatItHas(site)).find(v => place(v.source)) : undefined
  const used = other ? await chooseSection(site, kind, other.id) : null
  if (!used?.ok) return { shown: false, drawn }
  return { shown: pageSources(used.session.pages?.[SHOWCASE_PAGE_KEY]).some(place), drawn: true }
}

/** A photo wish on what the page wears: `look` for a ready-made design, `custom` for a paid one, neither for none. */
export async function photoWish(site: ShowcaseSiteRow, subject: string, worn: { look: Parameters<typeof versionsFor>[0] | null; custom: boolean; page: PageDoc | undefined }): Promise<ChangeDone> {
  if (worn.custom) return pageShowsTop(worn.page) ? changePhoto(site, subject) : answer(false, 'This design shows no photo at the top.', 'photoNotShown', { kept: 'no' })
  if (!worn.look) return answer(false, 'Pick a design first.', 'pickDesign')
  const got = await changePhoto(site, subject)
  if (!got.ok) return got
  const r = await drawWithPicture((await getShowcaseById(site.id)) ?? site, 'opening')
  return drawnIf(r.shown ? got : answer(false, 'The photo is kept, but this design shows no photo at the top.', 'photoNotShown', { kept: 'yes' }), r.drawn)
}

export async function changePhoto(site: ShowcaseSiteRow, subject: string): Promise<ChangeDone> {
  const query = photoQuery(subject) || photoQuery(site.business.profession) || photoQuery(site.business.name)
  if (!query) return answer(false, 'Say what the photo should show.', 'photoSubject')
  const hits = await searchPhotos(query, 'wide').catch(() => null)
  if (hits === null) return answer(false, 'The photo libraries cannot be reached right now. Try again in a little while.', 'photoOffline')
  const shown = new Set((site.content.pictures ?? []).map(p => p.credit?.pageUrl).filter(Boolean))
  for (const h of hits.filter(x => !shown.has(x.pageUrl)).slice(0, TRIES)) {
    const got = await pickPhoto(query, 'wide', h.id).catch(() => null)
    if (!got) continue
    const now = (await getShowcaseById(site.id)) ?? site
    const pictures = [{ image: got.url, alt: got.alt, credit: got.credit, at: 0 }, ...(now.content.pictures ?? []).filter(p => p.at !== 0)]
    const saved = await updateShowcase(site.id, { content: cleanContent({ ...now.content, pictures }) })
    return saved ? answer(true, `The opening shows a new photo of ${query}.`, 'photoNew', { subject: query }) : answer(false, 'Your site could not be found.', 'siteGone')
  }
  return answer(false, `No fitting photo of ${query} was found. Send one of your own and it goes in.`, 'photoNone', { subject: query })
}

/** The opening's own picture taken out; a work photo there is the owner's and changes only with their work photos. */
export async function removePhoto(site: ShowcaseSiteRow): Promise<ChangeDone> {
  const now = (await getShowcaseById(site.id)) ?? site
  const first = pictureViews(now.content)[0]
  if (!first?.image) return answer(true, 'The opening shows no photo.', 'photoAbsent')
  if (first.kind === 'work') return answer(false, 'The opening shows your first work photo. It changes with your work photos, in your details.', 'photoWork')
  const pictures = (now.content.pictures ?? []).filter(p => p.image !== first.image)
  const saved = await updateShowcase(site.id, { content: cleanContent({ ...now.content, pictures }) })
  if (!saved) return answer(false, 'Your site could not be found.', 'siteGone')
  const next = !!pictureViews(saved.content)[0]?.image
  return answer(true, next ? 'That photo is taken out. The opening shows the next one now.' : 'The opening photo is taken out.', 'photoOut', { next: next ? 'yes' : 'no' })
}

const MORE_AT_ONCE = 3

/**
 * A wish for more pictures done, not written down: what they sell gets the photos it lacks, and the page's free picture
 * places get photos of what they asked to see, else of the business; then the design is drawn again. None found is said.
 */
export async function morePhotos(site: ShowcaseSiteRow, subject: string, worn: { look: Parameters<typeof versionsFor>[0] | null; custom: boolean }): Promise<ChangeDone> {
  const say = (ok: boolean, said: string, key: ChangeMessageKey, values?: Record<string, string>): ChangeDone => ({ ...answer(ok, said, key, values), label: 'more photos' })
  if (!worn.look && !worn.custom) return say(false, 'Pick a design first.', 'pickDesign')
  const query = photoQuery(subject) || photoQuery(site.business.profession) || photoQuery(site.business.name)
  if (!query) return say(false, 'Say what the photos should show.', 'photoSubject')
  const before = (await getShowcaseById(site.id)) ?? site
  const services = await servicePictures(before.content.services, businessKind(before), site.id, freshReading(before.content.words)).catch(() => before.content.services)
  const served = services.filter((x, i) => x.image && !before.content.services[i]?.image).length
  const hits = await searchPhotos(query, 'wide').catch(() => null)
  if (hits === null && !served) return say(false, 'The photo libraries cannot be reached right now. Try again in a little while.', 'photoOffline')
  const taken = new Set((before.content.pictures ?? []).map(p => p.at))
  const free = Array.from({ length: SHOWCASE_LIMITS.pictures }, (_, i) => i).filter(i => !taken.has(i))
  const shown = new Set([...(before.content.pictures ?? []).map(p => p.credit?.pageUrl), ...services.map(x => x.credit?.pageUrl)].filter(Boolean))
  const added: NonNullable<ShowcaseSiteRow['content']['pictures']> = []
  for (const h of (hits ?? []).filter(x => !shown.has(x.pageUrl)).slice(0, TRIES)) {
    if (added.length >= Math.min(MORE_AT_ONCE, free.length)) break
    const got = await pickPhoto(query, 'wide', h.id).catch(() => null)
    if (got) added.push({ image: got.url, alt: got.alt, credit: got.credit, at: free[added.length] })
  }
  const count = served + added.length
  if (!count) return say(false, `No more fitting photos of ${query} were found. Send your own and they go in.`, 'photosNone', { subject: query })
  // Onto what the site holds now; a service picture lands only where the service still has none.
  const now = (await getShowcaseById(site.id)) ?? site
  const withImages = now.content.services.map(x => x.image ? x : { ...x, ...pick(services.find(y => y.title === x.title)) })
  const saved = await updateShowcase(site.id, { content: cleanContent({ ...now.content, services: withImages, pictures: [...(now.content.pictures ?? []), ...added.filter(a => !(now.content.pictures ?? []).some(p => p.at === a.at))] }) })
  if (!saved) return say(false, 'Your site could not be found.', 'siteGone')
  const drawn = !!worn.look && (await refitDesign(saved))
  return drawnIf(say(true, `${count} more photo${count === 1 ? '' : 's'} of ${query} added to your site.`, 'photosAdded', { subject: query, count: String(count), many: count === 1 ? 'no' : 'yes' }), drawn)
}

const pick = (x: { image?: string | null; credit?: unknown } | undefined) => (x?.image ? { image: x.image, credit: x.credit } : {})
