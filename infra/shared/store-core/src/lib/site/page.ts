import { emptyDoc, normalizeDoc, pageRefKey, type PageDoc, type PageKey, type SiteAudience, type SiteSurface } from '@jeffi/site-blocks'
import { verifyHomepagePreviewToken } from '@/lib/catalog/homepage-preview-token'
import { getWebSurface } from '@/lib/catalog/web-surface'
import { canvasDoc, getPublishedPage, getShopperPage, getSiteDraft, siteBuilderEnabled } from './store'

export interface SitePageRef {
  audience: SiteAudience
  page: PageKey
  slug?: string
}

type Layout = { doc: PageDoc; title?: string | null }

/** Phone browsers use the desktop layout until there is something on the phone one. */
async function layoutFor(surface: SiteSurface, load: (s: SiteSurface) => Promise<Layout | null>): Promise<Layout | null> {
  const own = await load(surface)
  return surface === 'web_mobile' && !own?.doc.order.length ? ((await load('web')) ?? own) : own
}

/**
 * The document a content page renders: with a Site Builder preview token, the draft's version (blocks selectable);
 * otherwise the published one while Site Builder is live. Null: render the store's built-in page, also for a page
 * without a block (a theme leaves those it has no design for like that); an owner's own page (/p/<slug>) stays.
 */
export async function loadSitePage(
  ref: SitePageRef,
  params: { preview?: string; layout?: string } = {}
): Promise<{ doc: PageDoc; surface: SiteSurface; selectable: boolean; title: string | null } | null> {
  const preview = await verifyHomepagePreviewToken(params.preview)
  const at = (surface: SiteSurface) => ({ ...ref, surface, slug: ref.slug ?? '' })
  if (preview?.kind === 'site') {
    const raw = await getWebSurface(params.layout, true)
    const surface: SiteSurface = raw === 'web' ? 'web' : 'web_mobile'
    const draft = await getSiteDraft(preview.draftId)
    const page = await layoutFor(surface, async s => {
      const own = draft?.docs.pages?.[pageRefKey(at(s))]
      return own ? { doc: normalizeDoc(own) } : getPublishedPage(at(s))
    })
    return { doc: await canvasDoc(page?.doc ?? emptyDoc(), ref.page), surface, selectable: true, title: null }
  }
  if (!(await siteBuilderEnabled())) return null
  const surface: SiteSurface = (await getWebSurface()) === 'web' ? 'web' : 'web_mobile'
  const page = await layoutFor(surface, s => getShopperPage(at(s)))
  if (!page || (!page.doc.order.length && ref.page !== 'custom')) return null
  return { doc: page.doc, surface, selectable: false, title: page.title ?? null }
}
