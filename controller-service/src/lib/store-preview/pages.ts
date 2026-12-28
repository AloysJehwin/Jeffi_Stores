// Which pages a store preview has, by the address a shopper's link carries. Client-safe: the page and its bar read it.

export interface PreviewPage {
  /** The design's page: `store:<page>`. */
  page: 'home' | 'products' | 'product' | 'category' | 'categories' | 'about' | 'contact'
  /** The product or category shown. */
  slug?: string
  /** What was searched for. */
  search?: string
}

const PAGES: [RegExp, PreviewPage['page']][] = [
  [/^\/?$/, 'home'],
  [/^\/categor(?:y|ies)\/([^/]+)\/?$/, 'category'],
  [/^\/categories\/?$/, 'categories'],
  [/^\/products?\/([^/]+)\/?$/, 'product'],
  [/^\/(?:products|shop|search|collections?(?:\/[^/]+)?)\/?$/, 'products'],
  [/^\/about\/?$/, 'about'],
  [/^\/contact\/?$/, 'contact'],
]

const decoded = (s: string) => {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

/** The page behind a store path, or null: the cart, the account and the policies come with the real store. */
export function previewPageOf(path: string, query: URLSearchParams = new URLSearchParams()): PreviewPage | null {
  for (const [re, page] of PAGES) {
    const m = re.exec(path)
    if (!m) continue
    if (page !== 'products') return m[1] ? { page, slug: decoded(m[1]) } : { page }
    const category = query.get('category')?.trim()
    if (category) return { page: 'category', slug: category }
    const search = (query.get('search') ?? query.get('q'))?.trim().slice(0, 80)
    return search ? { page, search } : { page }
  }
  return null
}
