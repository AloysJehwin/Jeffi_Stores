import { blockVisible, normalizeDoc, pageRefKey, topBlocks, type PageDoc, type PageRef, type SiteAudience, type SiteSurface } from '@jeffi/site-blocks'
import { getPublishedPage, getShopperPage, getSiteDraft, siteBuilderEnabled } from './store'
import type { ChromeLink, SiteChrome } from './chrome-types'

// The published header links, footer columns and announcements for a layout, or null while Site Builder is off (the
// storefront then keeps its built-in header and footer). With a draft (Site Builder's canvas), its versions win.
export async function getSiteChrome(audience: SiteAudience, surface: SiteSurface, draftId?: string | null): Promise<SiteChrome | null> {
  const draft = draftId ? await getSiteDraft(draftId).catch(() => null) : null
  if (!draft && !(await siteBuilderEnabled())) return null
  const page = async (ref: PageRef): Promise<{ doc: PageDoc } | null> => {
    const own = draft?.docs.pages?.[pageRefKey(ref)]
    // A draft's canvas shows the store's own words; shoppers read the published page in their language.
    return own ? { doc: normalizeDoc(own) } : draft ? getPublishedPage(ref) : getShopperPage(ref)
  }
  const at = (p: 'header' | 'footer' | 'announcement') =>
    page({ audience, surface, page: p, slug: '' }).then(async x => x ?? (audience === 'business' ? page({ audience: 'store', surface, page: p, slug: '' }) : null))
  const [header, footer, announcement] = await Promise.all([at('header'), at('footer'), at('announcement')])
  const now = Date.now()
  const shown = (p: typeof header) => (p ? topBlocks(p.doc).filter(b => blockVisible(b, now)) : [])
  const links = (v: unknown) => (Array.isArray(v) ? (v as ChromeLink[]).filter(l => l?.label && l?.href) : [])

  const nav = shown(header).find(b => b.type === 'nav_links')
  const columns = shown(footer).filter(b => b.type === 'footer_column')
  const note = shown(footer).find(b => b.type === 'footer_note')
  const chrome: SiteChrome = {
    nav: nav ? links(nav.props.links) : null,
    footer: footer
      ? { columns: columns.map(c => ({ title: String(c.props.title ?? ''), links: links(c.props.links) })), note: note ? String(note.props.text ?? '') || null : null }
      : null,
    announcements: shown(announcement)
      .filter(b => b.type === 'announcement' && b.props.text)
      .map(b => ({ text: String(b.props.text), href: (b.props.href as string | null) ?? null, tone: (b.props.tone as 'brand' | 'dark' | 'accent') ?? 'dark' })),
  }
  return draft ? chrome : localizeChromeLinks(chrome)
}

/** Menu links to a product or category page go to the shopper's language's own slug. */
async function localizeChromeLinks(chrome: SiteChrome): Promise<SiteChrome> {
  const [{ contentLocaleForRequest }, { localizeCatalogHrefs }] = await Promise.all([
    import('@/lib/i18n/content/overlay'),
    import('@/lib/i18n/content/entities/catalog-slugs'),
  ])
  const hrefs = [...(chrome.nav ?? []), ...(chrome.footer?.columns.flatMap(c => c.links) ?? [])].map(l => l.href).concat(chrome.announcements.map(a => a.href ?? ''))
  const moved = await contentLocaleForRequest()
    .then(locale => localizeCatalogHrefs(hrefs, locale))
    .catch(() => new Map<string, string>())
  if (!moved.size) return chrome
  const link = (l: ChromeLink): ChromeLink => (moved.has(l.href) ? { ...l, href: moved.get(l.href)! } : l)
  return {
    nav: chrome.nav?.map(link) ?? null,
    footer: chrome.footer ? { ...chrome.footer, columns: chrome.footer.columns.map(c => ({ ...c, links: c.links.map(link) })) } : null,
    announcements: chrome.announcements.map(a => (a.href && moved.has(a.href) ? { ...a, href: moved.get(a.href)! } : a)),
  }
}
