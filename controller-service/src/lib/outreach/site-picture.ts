import 'server-only'
import { cleanBusiness, cleanContent } from '@/lib/showcase/clean'
import { getShowcaseById, updateShowcase, type ShowcaseSiteRow } from '@/lib/showcase/store'
import { SHOWCASE_IMAGE_MAX_BYTES, SHOWCASE_IMAGE_TYPES, uploadShowcaseImage } from '@controller/lib/showcase-builder/uploads'
import { syncShowcaseStudio } from '@controller/lib/showcase-builder/studio'
import { getStudioSession } from '@controller/lib/site-studio/sessions'
import { siteHolderId } from './claim'
import { isKeptSticker, keptBytes, keptFile, keptFiles } from './reply-files'
import type { OutreachContact } from './types'

// A picture they sent on WhatsApp, put on their Showcase: the logo, the opening photo, or a work sample. The kept file
// stays private; the site gets its own public copy (showcase-builder/uploads.ts). A claimed site is its owner's: never touched.

export const PICTURE_USES = ['logo', 'photo', 'work'] as const
export type PictureUse = (typeof PICTURE_USES)[number]

export type PlaceError = 'no_site' | 'site_claimed' | 'no_picture' | 'not_a_picture' | 'too_large' | 'not_saved'
export type PlaceResult = { ok: true; as: PictureUse; url: string; fileId: string } | { ok: false; error: PlaceError }

type Contact = Pick<OutreachContact, 'id' | 'status' | 'showcase_site_id'> & { owner_id?: string | null }

/** `file` is a kept file's id or media link; empty takes the newest picture they sent. A sticker is never one. */
export async function placeSentPicture(contact: Contact, o: { as: PictureUse; file?: string | null; caption?: string | null }): Promise<PlaceResult> {
  const site = contact.showcase_site_id ? await getShowcaseById(contact.showcase_site_id) : null
  if (!site) return { ok: false, error: 'no_site' }
  if (contact.status === 'claimed' || site.ownerId !== (await siteHolderId(contact))) return { ok: false, error: 'site_claimed' }
  const f = o.file?.trim() ? await keptFile(contact.id, o.file) : ((await keptFiles(contact.id, { kind: 'image', limit: 10 })).find(x => !isKeptSticker(x)) ?? null)
  if (!f) return { ok: false, error: 'no_picture' }
  if (f.kind !== 'image' || isKeptSticker(f) || !SHOWCASE_IMAGE_TYPES.includes(f.mime_type)) return { ok: false, error: 'not_a_picture' }
  if (Number(f.size_bytes) > SHOWCASE_IMAGE_MAX_BYTES) return { ok: false, error: 'too_large' }
  let up: Awaited<ReturnType<typeof uploadShowcaseImage>>
  try {
    up = await uploadShowcaseImage(await keptBytes(f), site.ownerId, o.as === 'logo' ? 'logo' : 'work')
  } catch (e) {
    console.warn('[outreach] sent picture not uploaded:', (e as Error)?.message)
    return { ok: false, error: 'not_saved' }
  }
  const caption = (o.caption ?? '').replace(/\s+/g, ' ').trim().slice(0, 120)
  const now = (await getShowcaseById(site.id)) ?? site
  const saved =
    o.as === 'logo'
      ? await updateShowcase(site.id, { business: cleanBusiness({ ...now.business, logo: up.url }) })
      : o.as === 'photo'
        ? await updateShowcase(site.id, { content: cleanContent({ ...now.content, pictures: [{ image: up.url, alt: caption || now.business.name, at: 0 }, ...(now.content.pictures ?? []).filter(p => p.at !== 0)] }) })
        : await updateShowcase(site.id, { content: cleanContent({ ...now.content, work: [{ title: caption || 'Our work', image: up.url }, ...now.content.work] }) })
  if (!saved) return { ok: false, error: 'not_saved' }
  await settle(saved, o.as)
  return { ok: true, as: o.as, url: up.url, fileId: f.id }
}

/** The studio's answers follow a new logo, and the worn design is drawn again for what the site has now. Best effort. */
async function settle(site: ShowcaseSiteRow, as: PictureUse): Promise<void> {
  if (as === 'logo') {
    const session = await getStudioSession(site.ownerId, 'showcase', site.id).catch(() => null)
    if (session) await syncShowcaseStudio(session, site).catch(e => console.warn('[outreach] studio not synced after a sent logo:', (e as Error)?.message))
  }
  await import('@controller/lib/showcase-builder/design')
    .then(d => d.refitDesign(site))
    .catch(e => console.warn('[outreach] design not refitted after a sent picture:', (e as Error)?.message))
}
