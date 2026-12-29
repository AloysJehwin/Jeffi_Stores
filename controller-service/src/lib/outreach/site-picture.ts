import 'server-only'
import type { DriveFileRow } from '@/lib/drive/files'
import { cleanBusiness, cleanContent } from '@/lib/showcase/clean'
import { getShowcaseById, updateShowcase, type ShowcaseSiteRow } from '@/lib/showcase/store'
import { SHOWCASE_PAGE_KEY } from '@/lib/showcase/types'
import { drawWithPicture, pageShows } from '@controller/lib/showcase-builder/change-photo'
import { refitDesign } from '@controller/lib/showcase-builder/design'
import { SHOWCASE_IMAGE_MAX_BYTES, SHOWCASE_IMAGE_TYPES, uploadShowcaseImage } from '@controller/lib/showcase-builder/uploads'
import { syncShowcaseStudio } from '@controller/lib/showcase-builder/studio'
import { getStudioSession } from '@controller/lib/site-studio/sessions'
import { pushPage } from './build/run'
import { inOrder } from './build/site-queue'
import { siteHolderId } from './claim'
import { getContact } from './contacts'
import { outreachPool } from './db'
import { dropPublicCopy, rememberPublicCopy } from './public-copies'
import { isKeptSticker, keptBytes, keptFile, keptFiles } from './reply-files'
import { isPicture } from './reply-media'
import type { OutreachContact } from './types'

// A picture they sent on WhatsApp, put on their Showcase: the logo, the opening photo, or a work sample. The kept file
// stays private; the site gets its own public copy (showcase-builder/uploads.ts). A claimed site is its owner's: never
// touched. It is placed once the page shows it; one the page has no place for stays with the site and is said so.

export const PICTURE_USES = ['logo', 'photo', 'work'] as const
export type PictureUse = (typeof PICTURE_USES)[number]

/** `picture_not_kept`: their newest picture could not be kept. `not_shown`: it is with the site, but the page does not show it. */
export type PlaceError = 'no_site' | 'site_claimed' | 'no_picture' | 'picture_not_kept' | 'not_a_picture' | 'too_large' | 'not_saved' | 'not_shown'
export type PlaceResult = { ok: true; as: PictureUse; url: string; fileId: string } | { ok: false; error: PlaceError }

type Contact = Pick<OutreachContact, 'id' | 'status' | 'showcase_site_id'> & { owner_id?: string | null }
type PictureWish = { as: PictureUse; file?: string | null; caption?: string | null }

const warned = (what: string) => (e: unknown) => {
  console.warn(`[outreach] sent picture, ${what}:`, (e as Error)?.message)
  return null
}

/** `file` is a kept file's id or media link; empty takes the newest picture they sent. A sticker is never one. */
export async function placeSentPicture(contact: Contact, o: PictureWish): Promise<PlaceResult> {
  const site = contact.showcase_site_id ? await getShowcaseById(contact.showcase_site_id) : null
  if (!site) return { ok: false, error: 'no_site' }
  if (contact.status === 'claimed' || site.ownerId !== (await siteHolderId(contact))) return { ok: false, error: 'site_claimed' }
  const f = o.file?.trim() ? await keptFile(contact.id, o.file) : await newestPicture(contact.id)
  if (f === 'not_kept') return { ok: false, error: 'picture_not_kept' }
  if (!f) return { ok: false, error: 'no_picture' }
  if (f.kind !== 'image' || isKeptSticker(f) || !SHOWCASE_IMAGE_TYPES.includes(f.mime_type)) return { ok: false, error: 'not_a_picture' }
  if (Number(f.size_bytes) > SHOWCASE_IMAGE_MAX_BYTES) return { ok: false, error: 'too_large' }
  let url: string
  try {
    url = (await uploadShowcaseImage(await keptBytes(f), site.ownerId, o.as === 'logo' ? 'logo' : 'work')).url
  } catch (e) {
    warned('not uploaded')(e)
    return { ok: false, error: 'not_saved' }
  }
  let placed: 'shown' | PlaceError
  try {
    await rememberPublicCopy(contact.id, url, site.id)
    // In the site's turn: a wish at the same moment neither writes over the picture nor is written over by it.
    placed = await inOrder(site.id, async (): Promise<'shown' | PlaceError> => {
      const saved = await save(contact.id, site, url, o)
      return typeof saved === 'string' ? saved : (await show(saved, o.as, url)) ? 'shown' : 'not_shown'
    })
  } catch (e) {
    warned('not saved')(e)
    placed = 'not_saved'
  }
  if (placed === 'shown') return { ok: true, as: o.as, url, fileId: f.id }
  if (placed !== 'not_shown') await dropPublicCopy(url)
  return { ok: false, error: placed }
}

/**
 * The newest picture they sent, by the order their messages came. 'not_kept' when that one could not be kept: the one
 * before it was sent for something else.
 */
async function newestPicture(contactId: string): Promise<DriveFileRow | 'not_kept' | null> {
  // The files of a message as reply-media.ts isPicture reads them: a picture sent as a file is a document.
  const r = await outreachPool().query(
    `SELECT e.data->'media' AS media FROM outreach_events e JOIN outreach_messages m ON m.contact_id = e.contact_id AND m.id::text = e.data->>'message_id'
      WHERE e.contact_id = $1 AND e.kind = 'whatsapp_in'
        AND jsonb_path_exists(e.data, '$.media[*] ? (@.kind == "image" || (@.kind == "document" && @.mime starts with "image/"))')
      ORDER BY m.created_at DESC LIMIT 1`,
    [contactId]
  )
  const sent = r.rows[0]?.media as { kind: string; mime?: string; file_id?: string }[] | null | undefined
  if (!sent) return (await keptFiles(contactId, { kind: 'image', limit: 10 })).find(f => !isKeptSticker(f)) ?? null
  const kept = sent.filter(f => isPicture(f) && f.file_id).pop()
  return kept?.file_id ? keptFile(contactId, kept.file_id) : 'not_kept'
}

/** The picture on the site as it is after the upload, or why not: meanwhile the site can be theirs, or gone. */
async function save(contactId: string, was: ShowcaseSiteRow, url: string, o: PictureWish): Promise<ShowcaseSiteRow | PlaceError> {
  const [contact, now] = await Promise.all([getContact(contactId), getShowcaseById(was.id)])
  if (!contact || !now) return 'not_saved'
  if (contact.status === 'claimed' || now.ownerId !== was.ownerId) return 'site_claimed'
  const caption = (o.caption ?? '').replace(/\s+/g, ' ').trim().slice(0, 120)
  const saved =
    o.as === 'logo'
      ? await updateShowcase(now.id, { business: cleanBusiness({ ...now.business, logo: url }) })
      : o.as === 'photo'
        ? await updateShowcase(now.id, { content: cleanContent({ ...now.content, pictures: [{ image: url, alt: caption || now.business.name, at: 0 }, ...(now.content.pictures ?? []).filter(p => p.at !== 0)] }) })
        : await updateShowcase(now.id, { content: cleanContent({ ...now.content, work: [{ title: caption || 'Our work', image: url }, ...now.content.work] }) })
  return saved ?? 'not_saved'
}

/**
 * The page drawn again so that it shows the picture, onto a live site too (still the outreach owner's), and whether it
 * does now. Never throws: the site has the picture by then.
 */
async function show(site: ShowcaseSiteRow, as: PictureUse, image: string): Promise<boolean> {
  const read = async () => (await getShowcaseById(site.id).catch(warned('site not read'))) ?? site
  const studio = () => getStudioSession(site.ownerId, 'showcase', site.id).catch(() => null)
  if (as === 'logo') {
    const session = await studio()
    if (session) await syncShowcaseStudio(session, site).catch(warned('studio not synced'))
  }
  const draw = as === 'logo' ? refitDesign(site) : drawWithPicture(site, as === 'photo' ? 'opening' : 'work').then(r => r.drawn)
  const drawn = await draw.catch(warned('design not drawn again'))
  const row = await read()
  const session = await studio()
  const page = session?.pages?.[SHOWCASE_PAGE_KEY]
  // A draft took the drawn page already (wearDesign), unless that failed.
  const behind = !!page && !pageShows(row, image) && pageShows({ ...row, page }, image)
  if (row.ownerId === site.ownerId && (behind || (drawn && row.status === 'live'))) {
    await pushPage(row, session).catch(warned('page not updated'))
    return pageShows(await read(), image)
  }
  return pageShows(row, image)
}
