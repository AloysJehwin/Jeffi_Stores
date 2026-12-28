import 'server-only'
import type { PageDoc } from '@jeffi/site-blocks'
import type { SampleCatalog } from '@/lib/site/data/types'
import { themePages } from '@/lib/site/themes/pages'
import type { ShopTrade } from '@controller/lib/outreach/shops/model'
import { lookTheme } from './look'
import type { StorePreview } from './model'
import type { PreviewPage } from './pages'

// A preview's pages: the ready-made design without the parts that would invent something, over the page's own goods.

const CHROME = ['announcement', 'header', 'footer', 'card']

/** Parts that show made-up goods when a store has none: paid services, and sizes and colours where nothing is worn. */
const invented = (trade: ShopTrade): ReadonlySet<string> => new Set(trade === 'clothes' ? ['ProductAddons'] : ['ProductAddons', 'VariantPicker'])

function without(value: unknown, names: ReadonlySet<string>): unknown {
  if (Array.isArray(value)) return value.map(v => without(v, names))
  if (!value || typeof value !== 'object') return value
  const node = value as { t?: unknown; name?: unknown }
  if (node.t === 'cmp' && names.has(node.name as string)) return { t: 'frag', children: [] }
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, without(v, names)]))
}

/** The page and what stands around it, by page key; null for a design that is gone. */
export async function previewPages(p: Pick<StorePreview, 'look' | 'trade'>, page: PreviewPage['page'], india: boolean): Promise<Record<string, PageDoc> | null> {
  const style = lookTheme(p.look)?.style
  const pages = style ? await themePages(style, 'store', [page, ...CHROME].map(k => `store:${k}`), india) : null
  if (!pages?.[`store:${page}`]) return null
  return page === 'product' ? { ...pages, 'store:product': without(pages['store:product'], invented(p.trade)) as PageDoc } : pages
}

/**
 * What the page itself shows. The design's product and category pages draw the first featured product and the first
 * category, and its lists everything, so the one asked for is put there. Null when there is no such one.
 */
export function pageGoods(catalog: SampleCatalog, at: PreviewPage): SampleCatalog | null {
  if (at.page === 'product') {
    const one = catalog.products.find(p => p.slug === at.slug)
    return one ? { ...catalog, products: [{ ...one, featured: true }, ...catalog.products.filter(p => p !== one)] } : null
  }
  if (at.page === 'category') {
    const one = catalog.categories.find(c => c.slug === at.slug)
    // Without `seo` the design shows a note to the owner on how to write one.
    return one ? { ...catalog, categories: [{ ...one, seo: '' }], products: catalog.products.filter(p => p.category === one.slug) } : null
  }
  const words = (at.search ?? '').toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return catalog
  const names = new Map(catalog.categories.map(c => [c.slug, c.name]))
  const hits = catalog.products.filter(p => {
    const text = `${p.name} ${names.get(p.category) ?? ''} ${p.description ?? ''}`.toLowerCase()
    return words.every(w => text.includes(w))
  })
  return { ...catalog, products: hits.length ? hits : catalog.products }
}
