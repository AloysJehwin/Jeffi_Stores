import { cloneDoc, type SiteAudience } from '@jeffi/site-blocks'
import { clearLeftBehind } from './left-behind'
import { getSiteDraft, saveDraftPage, saveDraftTheme } from './store'
import { sitePacks } from './packs'
import { getStoreRegion } from '@/lib/region/store-region-server'

/**
 * Writes a site pack's pages (fresh block ids) and theme into a draft; the studio's pages it lacks go back to the
 * built-in ones. Returns the pages written, or null if unknown.
 */
export async function applySitePack(draftId: string, packId: string, adminId: string | null): Promise<{ pages: number; audience: SiteAudience } | null> {
  const pack = sitePacks((await getStoreRegion()).isIndia).find(p => p.id === packId)
  if (!pack) return null
  if (!(await getSiteDraft(draftId))) throw new Error('Draft not found')
  for (const p of pack.pages) {
    await saveDraftPage(draftId, { audience: p.audience, surface: p.surface, page: p.page, slug: '' }, cloneDoc(p.doc, () => crypto.randomUUID()), adminId)
  }
  await clearLeftBehind(draftId, pack.pages, adminId)
  const audience = pack.pages[0]?.audience ?? 'store'
  if (pack.theme) await saveDraftTheme(draftId, audience, pack.theme, adminId)
  return { pages: pack.pages.length, audience }
}
