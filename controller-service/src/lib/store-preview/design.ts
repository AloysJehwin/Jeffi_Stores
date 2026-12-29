import 'server-only'
import type { PageDoc } from '@jeffi/site-blocks'
import type { SampleCatalog } from '@/lib/site/data/types'
import type { ThemeStyleId } from '@/lib/site/themes/catalog'
import { themePages } from '@/lib/site/themes/pages'
import type { ShopTrade } from '@controller/lib/outreach/shops/model'
import { lookTheme } from './look'
import type { StorePreview } from './model'
import type { MenuLink, PreviewPage } from './pages'

// A preview's pages: the ready-made design without what would invent something or lead nowhere, over the page's own goods.

/** What stands around a page. The line above the header stays out: it takes a phone's first screen and says nothing about the shop. */
const CHROME = ['header', 'footer', 'card']

/**
 * The shelves kept below a design's opening, by their label. The others speak of offers, brands, reviews and ways of
 * working the shop never told us, or show the same few products once more. A design that isn't listed keeps them all.
 */
export const HOME_SHELVES: Partial<Record<ThemeStyleId, string[]>> = {
  minimalist: ['Shop by category'],
  glass: ['Shop by category', 'New this week', 'Featured collection'],
  brutalist: ['Shop by category', 'Shop by need', 'New this week'],
}

interface Node {
  t?: unknown
  name?: unknown
  value?: unknown
  props?: Record<string, unknown>
  children?: unknown
}
/** What becomes of a component: the node to draw, or null to take it out. */
type Rules = Record<string, (node: Node) => Node | null>

const gone = () => null
const lit = (node: Node, name: string, v: unknown): Node => ({ ...node, props: { ...node.props, [name]: { k: 'lit', v } } })
const blank = (n: Node) => n.t === 'text' && !String(n.value ?? '').trim()

/** The tree with its components after the rules. An element that only held one that was taken out goes with it. */
function fit(value: unknown, rules: Rules): unknown {
  if (Array.isArray(value)) return value.map(v => fit(v, rules)).filter((v, i) => v !== null || value[i] === null)
  if (!value || typeof value !== 'object') return value
  const was = value as Node
  const node = was.t === 'cmp' && Object.hasOwn(rules, String(was.name)) ? rules[String(was.name)](was) : was
  if (!node) return null
  // Outside a list something has to stand there.
  const out: Node = Object.fromEntries(Object.entries(node).map(([k, v]) => [k, v === null ? v : (fit(v, rules) ?? { t: 'frag', children: [] })]))
  const [before, after] = [node.children, out.children]
  return node.t === 'el' && Array.isArray(before) && Array.isArray(after) && after.length < before.length && after.every(blank) ? null : out
}

/**
 * For a store without sizes and paid services a design makes some up; sizes stay where something is worn. The buy bar
 * at the bottom of a phone stays away: the preview's own bar stands there.
 */
const productRules = (trade: ShopTrade): Rules => ({
  ProductAddons: gone,
  ...(trade === 'clothes' ? {} : { VariantPicker: gone }),
  AddToCart: node => lit(node, 'sticky', false),
})

/** The header leads to pages the preview has. The account needs a real store, and the search behind an icon asks one. */
const headerRules = (menu: MenuLink[]): Rules => ({
  NavLinks: node => lit(node, 'links', menu),
  AccountLink: gone,
  SearchBox: node => ((node.props?.variant as { v?: unknown } | undefined)?.v === 'bar' ? node : null),
})

const shelves = (doc: PageDoc, style: ThemeStyleId): PageDoc => {
  const kept = HOME_SHELVES[style]
  return kept ? { ...doc, order: doc.order.filter(id => kept.includes(String(doc.blocks[id]?.props.label))) } : doc
}

/** The page and what stands around it, by page key; null for a design that is gone. */
export async function previewPages(p: Pick<StorePreview, 'look' | 'trade'>, page: PreviewPage['page'], menu: MenuLink[], india: boolean): Promise<Record<string, PageDoc> | null> {
  const style = lookTheme(p.look)?.style
  const pages = style ? await themePages(style, 'store', [page, ...CHROME].map(k => `store:${k}`), india) : null
  const own = pages?.[`store:${page}`]
  if (!style || !pages || !own) return null
  const header = pages['store:header']
  return {
    ...pages,
    ...(header ? { 'store:header': fit(header, headerRules(menu)) as PageDoc } : {}),
    [`store:${page}`]: page === 'home' ? shelves(own, style) : page === 'product' ? (fit(own, productRules(p.trade)) as PageDoc) : own,
  }
}

/** Products at the top of the home page: two rows on a phone, one on a laptop. */
export const OPENING = 4

/**
 * What the page itself shows. The design's product and category pages draw the first featured product and the first
 * category, and its lists everything, so the one asked for is put there. Null when there is no such one.
 */
export function pageGoods(catalog: SampleCatalog, at: PreviewPage): SampleCatalog | null {
  // The opening has shown the first ones; the shelves below go on from there.
  if (at.page === 'home') return { ...catalog, products: [...catalog.products.slice(OPENING), ...catalog.products.slice(0, OPENING)] }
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
