// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { signupRegion } from '@controller/lib/region/tenant-region'
import { previewCatalog } from '@controller/lib/store-preview/catalog'
import { pageGoods, previewPages } from '@controller/lib/store-preview/design'
import { pickLook } from '@controller/lib/store-preview/look'
import type { ShopTrade } from '@controller/lib/outreach/shops/model'

const catalog = previewCatalog({ name: 'Made-up Stores', trade: 'books', region: signupRegion({ country: 'IN' }), products: [{ name: 'Blue Fountain Pen', price: 250, category: 'Pens' }] }).catalog

/** Every component a page draws. */
function parts(value: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach(v => parts(v, out))
  else if (value && typeof value === 'object') {
    const node = value as { t?: unknown; name?: unknown }
    if (node.t === 'cmp') out.add(String(node.name))
    Object.values(value).forEach(v => parts(v, out))
  }
  return out
}

describe('previewPages', () => {
  const page = async (trade: ShopTrade, at: 'home' | 'product' | 'about', theme = 'glass.mint') => {
    const look = pickLook({ name: 'Made-up Stores', trade, theme })
    return (await previewPages({ look, trade }, at, true))!
  }

  it('brings the page with what stands around it, and the product card of a design that has one', async () => {
    const around = ['store:announcement', 'store:footer', 'store:header']
    expect(Object.keys(await page('books', 'home')).sort()).toEqual([...around, 'store:home'])
    expect(Object.keys(await page('books', 'about', 'minimalist.ink')).sort()).toEqual(['store:about', 'store:announcement', 'store:card', 'store:footer', 'store:header'])
  }, 60_000)

  it('offers no paid service a shop never named, and sizes only where something is worn', async () => {
    const [books, clothes] = [parts((await page('books', 'product'))['store:product']), parts((await page('clothes', 'product'))['store:product'])]
    expect([books.has('ProductAddons'), clothes.has('ProductAddons')]).toEqual([false, false])
    expect([books.has('VariantPicker'), clothes.has('VariantPicker')]).toEqual([false, true])
    expect(books.has('AddToCart')).toBe(true)
  }, 60_000)

  it('is null for a design that is gone', async () => {
    expect(await previewPages({ look: { theme: 'nowhere.blue' }, trade: 'books' }, 'home', true)).toBeNull()
  })
})

describe('pageGoods', () => {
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
