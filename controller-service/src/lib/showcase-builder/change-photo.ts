import 'server-only'
import { cleanContent } from '@/lib/showcase/clean'
import { getShowcaseById, updateShowcase, type ShowcaseSiteRow } from '@/lib/showcase/store'
import { pictureViews } from '@/lib/showcase/views'
import type { ChangeDone } from './change-site'
import { photoQuery, pickPhoto, searchPhotos } from './pictures'

// A photo wish: a new picture for the page's opening from the free photo libraries, of what they asked to see, else of
// what the business does, never one the page shows already. None found is said as it is.

const TRIES = 6

export async function changePhoto(site: ShowcaseSiteRow, subject: string): Promise<ChangeDone> {
  const label = 'the opening photo'
  const fail = (said: string): ChangeDone => ({ what: 'photo', label, ok: false, said })
  const query = photoQuery(subject) || photoQuery(site.business.profession) || photoQuery(site.business.name)
  if (!query) return fail('Say what the photo should show.')
  const hits = await searchPhotos(query, 'wide').catch(() => null)
  if (hits === null) return fail('The photo libraries cannot be reached right now. Try again in a little while.')
  const shown = new Set((site.content.pictures ?? []).map(p => p.credit?.pageUrl).filter(Boolean))
  for (const h of hits.filter(x => !shown.has(x.pageUrl)).slice(0, TRIES)) {
    const got = await pickPhoto(query, 'wide', h.id).catch(() => null)
    if (!got) continue
    const now = (await getShowcaseById(site.id)) ?? site
    const pictures = [{ image: got.url, alt: got.alt, credit: got.credit, at: 0 }, ...(now.content.pictures ?? []).filter(p => p.at !== 0)]
    const saved = await updateShowcase(site.id, { content: cleanContent({ ...now.content, pictures }) })
    return saved ? { what: 'photo', label, ok: true, said: `The opening shows a new photo of ${query}.` } : fail('Your site could not be found.')
  }
  return fail(`No fitting photo of ${query} was found. Send one of your own and it goes in.`)
}

/** The opening's own picture taken out; a work photo there is the owner's and changes only with their work photos. */
export async function removePhoto(site: ShowcaseSiteRow): Promise<ChangeDone> {
  const label = 'the opening photo'
  const now = (await getShowcaseById(site.id)) ?? site
  const first = pictureViews(now.content)[0]
  if (!first?.image) return { what: 'photo', label, ok: true, said: 'The opening shows no photo.' }
  if (first.kind === 'work') return { what: 'photo', label, ok: false, said: 'The opening shows your first work photo. It changes with your work photos, in your details.' }
  const pictures = (now.content.pictures ?? []).filter(p => p.image !== first.image)
  const saved = await updateShowcase(site.id, { content: cleanContent({ ...now.content, pictures }) })
  if (!saved) return { what: 'photo', label, ok: false, said: 'Your site could not be found.' }
  const next = pictureViews(saved.content)[0]
  return { what: 'photo', label, ok: true, said: next?.image ? 'That photo is taken out. The opening shows the next one now.' : 'The opening photo is taken out.' }
}
