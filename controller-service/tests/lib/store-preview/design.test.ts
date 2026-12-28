// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { signupRegion } from '@controller/lib/region/tenant-region'
import { previewCatalog } from '@controller/lib/store-preview/catalog'
import { HOME_SHELVES, OPENING, pageGoods, previewPages } from '@controller/lib/store-preview/design'
import { pickLook } from '@controller/lib/store-preview/look'
import type { PreviewPage } from '@controller/lib/store-preview/pages'
import type { ShopTrade } from '@controller/lib/outreach/shops/model'

const catalog = previewCatalog({ name: 'Made-up Stores', trade: 'books', region: signupRegion({ country: 'IN' }), products: [{ name: 'Blue Fountain Pen', price: 250, category: 'Pens' }] }).catalog

interface Part {
  name: string
  props: Record<string, { v?: unknown }>
}
/** Every component a page draws, and the classes of every element. */
function drawn(value: unknown, out = { parts: [] as Part[], boxes: [] as string[] }) {
  if (Array.isArray(value)) value.forEach(v => drawn(v, out))
  else if (value && typeof value === 'object') {
    const node = value as { t?: unknown; name?: unknown; props?: Part['props'] }
    if (node.t === 'cmp') out.parts.push({ name: String(node.name), props: node.props ?? {} })
    if (node.t === 'el') out.boxes.push(String(node.props?.className?.v ?? ''))
    // The loading shape stored with a section isn't drawn in a preview.
    for (const [k, v] of Object.entries(value)) if (k !== 'skeleton') drawn(v, out)
  }
  return out
}
const names = (value: unknown) => new Set(drawn(value).parts.map(p => p.name))
const THEMES = ['minimalist.ink', 'glass.mint', 'brutalist.safety-orange']
const menu = [{ label: 'Home', href: '/' }, { label: 'Products', href: '/products' }]

describe('previewPages', () => {
  const page = async (trade: ShopTrade, at: PreviewPage['page'], theme = 'glass.mint') => {
    const look = pickLook({ name: 'Made-up Stores', trade, theme })
    return (await previewPages({ look, trade }, at, menu, true))!
  }

  it('brings the page with header and footer, and the product card of a design that has one', async () => {
    expect(Object.keys(await page('books', 'home')).sort()).toEqual(['store:footer', 'store:header', 'store:home'])
    expect(Object.keys(await page('books', 'products', 'minimalist.ink')).sort()).toEqual(['store:card', 'store:footer', 'store:header', 'store:products'])
  }, 60_000)

  it.each(THEMES)('keeps the shelves of %s that say nothing for the shop', async theme => {
    const style = theme.split('.')[0] as keyof typeof HOME_SHELVES
    const home = (await page('books', 'home', theme))['store:home']
    // In the design's order; a shelf that was renamed would go missing here.
    expect(home.order.map(id => home.blocks[id].props.label)).toEqual(HOME_SHELVES[style])
    expect(JSON.stringify(home.order.map(id => home.blocks[id].props.compiled))).not.toMatch(/off today|on sale now|this week's offers|testimonial/i)
  }, 60_000)

  it.each(THEMES)('leads the header of %s to pages the preview has', async theme => {
    const all = drawn((await page('books', 'home', theme))['store:header'])
    const [links, searches] = [all.parts.filter(p => p.name === 'NavLinks'), all.parts.filter(p => p.name === 'SearchBox')]
    expect(links.map(p => p.props.links.v)).toEqual([menu])
    // The search behind an icon would suggest the goods of the store this host belongs to.
    expect(searches.map(p => p.props.variant.v)).toEqual(['bar'])
    expect(all.parts.some(p => p.name === 'AccountLink')).toBe(false)
    expect(all.parts.some(p => p.name === 'CartIcon')).toBe(true)
  }, 60_000)

  it('takes the box of a part away with it, and leaves the others', async () => {
    const { boxes } = drawn((await page('books', 'home'))['store:header'])
    expect(boxes.some(c => c.includes('w-11') && c.includes('xl:hidden'))).toBe(false)
    expect(boxes.some(c => c.includes('w-56') && c.includes('xl:block'))).toBe(true)
  }, 60_000)

  it('offers no paid service a shop never named, sizes only where something is worn, and one bar at the bottom', async () => {
    const [books, clothes] = [(await page('books', 'product'))['store:product'], (await page('clothes', 'product'))['store:product']]
    expect([names(books).has('ProductAddons'), names(clothes).has('ProductAddons')]).toEqual([false, false])
    expect([names(books).has('VariantPicker'), names(clothes).has('VariantPicker')]).toEqual([false, true])
    expect(drawn(books).parts.filter(p => p.name === 'AddToCart').map(p => p.props.sticky.v)).toEqual([false])
  }, 60_000)

  it('is null for a design that is gone', async () => {
    expect(await previewPages({ look: { theme: 'nowhere.blue' }, trade: 'books' }, 'home', menu, true)).toBeNull()
  })
})

describe('pageGoods', () => {
  it('goes on below the opening with the products it has not shown', () => {
    const all = catalog.products.map(p => p.name)
    const g = pageGoods(catalog, { page: 'home' })!
    expect(g.products.map(p => p.name)).toEqual([...all.slice(OPENING), ...all.slice(0, OPENING)])
    expect(g.categories).toBe(catalog.categories)
  })

  it('puts the product asked for where the design draws the first featured one', () => {
    const last = catalog.products.at(-1)!
    const g = pageGoods(catalog, { page: 'product', slug: last.slug })!
    expect(g.products[0]).toEqual({ ...last, featured: true })
    expect(g.products).toHaveLength(catalog.products.length)
    expect(pageGoods(catalog, { page: 'product', slug: 'nothing-like-it' })).toBeNull()
  })

  it('shows one shelf with its own products', () => {
    const pens = catalog.categories.find(c => c.name === 'Pens')!
    const g = pageGoods(catalog, { page: 'category', slug: pens.slug })!
    expect(g.categories.map(c => c.name)).toEqual(['Pens'])
    // The shop's own first, then the examples that lie on the same shelf.
    expect(g.products[0].name).toBe('Blue Fountain Pen')
    expect(g.products.length).toBeGreaterThan(1)
    expect(g.products.every(p => p.category === pens.slug)).toBe(true)
    expect(pageGoods(catalog, { page: 'category', slug: 'no-shelf' })).toBeNull()
  })

  it('searches names and shelves, and shows everything when nothing fits', () => {
    const names = (search?: string) => pageGoods(catalog, { page: 'products', search })!.products.map(p => p.name)
    expect(names('fountain blue')).toEqual(['Blue Fountain Pen'])
    expect(names('PENS')).toContain('Blue Fountain Pen')
    expect(names('xylophone')).toHaveLength(catalog.products.length)
    expect(names()).toHaveLength(catalog.products.length)
  })
})
