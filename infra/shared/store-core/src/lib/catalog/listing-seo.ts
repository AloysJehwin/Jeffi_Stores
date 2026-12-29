// <head> metadata and BreadcrumbList JSON-LD for listing pages (products, categories, brands).
import type { Metadata } from 'next'
import { getStoreIdentity } from '@/lib/catalog/site-controls'
import { siteOrigin } from '@/app-shell/site-origin'
import { storeAlternates, type LocalizedPaths } from '@/lib/i18n/alternates'

const clip = (text: string | null | undefined, max = 160) => {
  const t = (text ?? '').replace(/\s+/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t
}

/** Below this many products a category or brand page is thin: noindex, and left out of the sitemap. */
export const MIN_LISTING_PRODUCTS = 3

/** `title | Store`, unless the title (an owner's SEO title, say) already names the store. */
export function withStoreName(title: string, store: string): string {
  return store && title.toLowerCase().includes(store.toLowerCase()) ? title : `${title} | ${store}`
}

export async function listingMetadata(opts: {
  title: string
  description?: string | null
  fallbackDescription: string
  path: string
  image?: string | null
  noindex?: boolean
  /** The page's own path in languages with a translated slug (`path` is the store's). */
  paths?: LocalizedPaths
  /** Languages the page's own text is translated into; others canonicalise to the default language. */
  translated?: readonly string[]
}): Promise<Metadata> {
  const [identity, alternates] = await Promise.all([getStoreIdentity(), storeAlternates(opts.path, opts.paths, opts.translated)])
  const description = clip(opts.description) || clip(opts.fallbackDescription)
  return {
    title: withStoreName(opts.title, identity.name),
    description,
    alternates,
    openGraph: {
      title: opts.title,
      description,
      url: alternates.canonical,
      type: 'website',
      ...(opts.image ? { images: [{ url: opts.image, alt: opts.title }] } : {}),
    },
    ...(opts.noindex ? { robots: { index: false, follow: true } } : {}),
  }
}

/** schema.org BreadcrumbList; the last crumb (the page itself) may omit its path. */
export async function breadcrumbJsonLd(items: Array<{ name: string; path?: string }>) {
  const origin = await siteOrigin()
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((crumb, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: crumb.name,
      ...(crumb.path ? { item: `${origin}${crumb.path}` } : {}),
    })),
  }
}

/** Safe body for <script type="application/ld+json">. */
export const ldJson = (data: unknown) => JSON.stringify(data).replace(/</g, '\\u003c')
