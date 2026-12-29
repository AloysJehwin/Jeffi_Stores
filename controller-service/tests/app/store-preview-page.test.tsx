import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cloneElement, createElement, isValidElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

// A store preview drawn whole, with the real ready-made designs and a made-up shop.

const h = vi.hoisted(() => ({ previewByToken: vi.fn() }))
vi.mock('react', async orig => ({ ...((await orig()) as object), cache: <T,>(fn: T) => fn }))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(async () => []), queryOne: vi.fn(async () => null), query: vi.fn(), withTransaction: vi.fn() }))
vi.mock('next/headers', () => ({ headers: async () => new Headers({ host: 'ecom.example' }), cookies: async () => ({ get: () => undefined }) }))
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`to ${to}`)
  },
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/',
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('next/link', () => ({ default: ({ href, children, prefetch: _ahead, ...rest }: { href: string; prefetch?: boolean; children?: ReactNode }) => createElement('a', { href, ...rest }, children) }))
vi.mock('@/contexts/AuthContext', async orig => ({ ...((await orig()) as object), useAuth: () => ({ user: null }) }))
vi.mock('@/contexts/ToastContext', async orig => ({ ...((await orig()) as object), useToast: () => ({ showToast: vi.fn(), showConfirm: vi.fn() }) }))
vi.mock('@controller/lib/store-preview/store', () => ({ previewByToken: h.previewByToken }))
vi.mock('@controller/app/(store-preview)/ecom/store-preview/[token]/PreviewBar', () => ({ default: (p: object) => createElement('pre', { id: 'bar' }, JSON.stringify(p)) }))

import { Resolve } from '@/components/visitor/site/code/interpret'
import StorePreviewPage, { generateMetadata } from '@controller/app/(store-preview)/ecom/store-preview/[token]/[[...path]]/page'
import { signupRegion } from '@controller/lib/region/tenant-region'
import { previewCatalog } from '@controller/lib/store-preview/catalog'
import { pickLook } from '@controller/lib/store-preview/look'
import type { PreviewInput, StorePreview } from '@controller/lib/store-preview/model'
import { previewPageOf } from '@controller/lib/store-preview/pages'

const TOKEN = 'AAAAAAAAAAAAAAAAAAAAAA'
const BASE = `/store-preview/${TOKEN}`

function preview(o: Partial<PreviewInput> & Partial<Pick<StorePreview, 'knowsShop' | 'filling'>> = {}): StorePreview {
  const { name = 'Made-up Books', trade = 'books', country = 'IN', city = 'Madhuranagar', language = 'en', knowsShop = false, filling = false, theme = 'glass.mint', products } = o
  const { catalog, own } = previewCatalog({ name, trade, city, products, region: signupRegion({ country }) })
  return { id: '1', token: TOKEN, name, trade, city: city ?? null, country, language: language!, look: pickLook({ name, trade, theme }), catalog, ownProducts: own, revision: 3, filling, knowsShop, expiresAt: '2027-01-28T06:30:00.000Z' }
}

// React 18's server renderer in the tests can't wait for async parts: they are resolved first.
const holds = (v: unknown): boolean => isValidElement(v) || (Array.isArray(v) && v.some(holds))
async function resolved(node: any): Promise<any> {
  if (Array.isArray(node)) return Promise.all(node.map(resolved))
  if (!isValidElement(node)) return node
  const { type, props } = node as { type: any; props: any }
  if (type === Resolve) return resolved(await props.promise)
  if (typeof type === 'function' && (type.constructor.name === 'AsyncFunction' || ['ProductItem', 'Sections', 'Shelf'].includes(type.name))) return resolved(await type(props))
  const over: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(props)) if (holds(v)) over[k] = await resolved(v)
  return Object.keys(over).length ? cloneElement(node, over as never) : node
}
/** The markup without its style sheets. */
const unstyled = (html: string) => html.split('<style').map((part, i) => (i ? part.slice(part.indexOf('</style>') + 8) : part)).join('')
async function open(path = '', query: Record<string, string> = {}) {
  const el = await StorePreviewPage({ params: Promise.resolve({ token: TOKEN, path: path.split('/').filter(Boolean) }), searchParams: Promise.resolve(query) })
  const html = renderToStaticMarkup(await resolved(el))
  const [, bar] = /<pre id="bar">(.*)<\/pre>/.exec(html) ?? []
  const design = unstyled(html).replace(/<pre id="bar">.*<\/pre>/, '')
  return { html, design, text: design.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '), bar: bar ? JSON.parse(bar.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, '&')) : null }
}

beforeEach(() => {
  h.previewByToken.mockReset().mockResolvedValue(preview())
})

describe('a store preview', () => {
  it("shows the shop's name, its own goods first and prices in its money", async () => {
    h.previewByToken.mockResolvedValue(preview({ products: [{ name: 'Blue Fountain Pen', price: 250, category: 'Pens' }] }))
    const { text, bar } = await open()
    expect(text).toContain('Made-up Books')
    expect(text).toContain('Blue Fountain Pen')
    expect(text).toContain('₹250')
    expect(bar.words.about).toContain('Your own products come first')
  }, 60_000)

  it('speaks the language of the shop on its bar, and of its country in the design', async () => {
    h.previewByToken.mockResolvedValue(preview({ country: 'DE', city: 'Musterstadt', language: 'de', knowsShop: true }))
    const { text, bar } = await open('products')
    expect(text).toContain('€')
    expect(text).not.toMatch(/₹|pin ?code|GST/i)
    expect([bar.lang, bar.dir, bar.words.take, bar.words.close]).toEqual(['de', 'ltr', 'Das wird mein Shop', 'Schließen'])
    expect(bar.words.until).toBe('Sie bleibt bis zum 28. Jan. 2027 offen.')
    expect(bar.words.about).toContain('Beispiele')
    expect(bar.words.removeBody).toContain('melden uns nicht wieder')
    h.previewByToken.mockResolvedValue(preview({ language: 'ar' }))
    const { words, dir } = (await open('categories')).bar
    // We don't know which shop this one is, so nothing is promised about writing to it.
    expect([dir, words.removeBody]).toEqual(['rtl', 'تُحذف فورًا.'])
  }, 60_000)

  it('shows the product, the shelf and the search that were asked for', async () => {
    const { catalog } = preview()
    const [book, shelf] = [catalog.products.at(-1)!, catalog.categories.at(-1)!]
    expect((await open(`products/${book.slug}`)).design).toMatch(new RegExp(`<h1[^>]*>[^<]*${book.name}`))
    const page = await open(`categories/${shelf.slug}`)
    for (const p of catalog.products) expect(page.text.includes(p.name), p.name).toBe(p.category === shelf.slug)
    const found = await open('products', { search: 'fountain' })
    expect(found.text).toContain('Fountain Pen')
    expect(found.text).not.toContain('Leather Journal')
  }, 60_000)

  it('promises nothing the shop never said: no services, sizes, reviews or crossed-out prices', async () => {
    const { catalog } = preview()
    for (const path of ['', 'products', `products/${catalog.products[0].slug}`]) {
      const { text } = await open(path)
      expect(text, path).not.toMatch(/installation|extended warranty|\bXL\b|\d+% off|\d+ reviews/i)
    }
  }, 60_000)

  it.each(['minimalist.ink', 'glass.mint', 'brutalist.safety-orange'])('opens %s with the name, the town and the first products, and goes on with others', async theme => {
    const products = [{ name: 'Blue Fountain Pen', price: 250, category: 'Pens' }]
    const made = preview({ theme, products })
    made.catalog.products.forEach((p, i) => (p.images = [`https://example.com/${i}.jpg`]))
    h.previewByToken.mockResolvedValue(made)
    const { design } = await open()
    const [, opening] = /<section data-opening=""[^>]*>([\s\S]*?)<\/section>/.exec(design)!
    expect(opening).toMatch(/<h1[^>]*>Made-up Books<\/h1><p[^>]*>Madhuranagar<\/p>/)
    const shown = made.catalog.products.slice(0, 4)
    expect([...opening.matchAll(/href="([^"]+)"/g)].map(m => m[1])).toEqual([...shown.map(p => `${BASE}/products/${p.slug}`), `${BASE}/products`])
    expect(shown[0].name).toBe('Blue Fountain Pen')
    // The two a phone shows first load at once, the others when they come near.
    expect([...opening.matchAll(/loading="(\w+)"/g)].map(m => m[1])).toEqual(['eager', 'eager', 'lazy', 'lazy'])
    // The header is all that stands before it, and there is one main heading.
    expect(design.slice(0, design.indexOf('<section data-opening'))).not.toContain('<section')
    expect(design.match(/<h1/g)).toHaveLength(1)
    const below = design.slice(design.indexOf('</section>', design.indexOf('data-opening')))
    expect(below).toContain(made.catalog.products[4].name)
  }, 60_000)

  it('brings its fonts from our own host, after the page', async () => {
    const { html } = await open()
    expect(html).not.toContain('fonts.googleapis')
    expect(html.indexOf('/api/fonts/css?')).toBeGreaterThan(html.indexOf('id="bar"'))
  }, 60_000)

  it('has no cart, account or policies, and sends an unknown address back into the shop', async () => {
    await expect(open('cart')).rejects.toThrow(`to ${BASE}`)
    await expect(open('products/nothing-like-it')).rejects.toThrow(`to ${BASE}/products`)
  }, 60_000)

  it('says when it is gone', async () => {
    h.previewByToken.mockResolvedValue(null)
    const { html, bar } = await open()
    expect(html).toContain('This preview is no longer here')
    expect(html).toContain('href="/"')
    expect(bar).toBeNull()
  })
})

describe("what the bar relies on in the designs' markup", () => {
  it.each(['minimalist.ink', 'glass.mint', 'brutalist.safety-orange'])('%s', async theme => {
    h.previewByToken.mockResolvedValue(preview({ theme }))
    const { design, bar } = await open()
    // Same-site links stand under the preview's address, so they also work in a new tab.
    const links = [...design.matchAll(/<a [^>]*href="([^"]+)"/g)].map(m => m[1])
    expect(links.filter(l => l.startsWith('/') && l !== BASE && !l.startsWith(`${BASE}/`))).toEqual([])
    expect(links.filter(l => previewPageOf(l.slice(BASE.length).split(/[?#]/)[0])).length).toBeGreaterThan(5)
    expect(design).toContain('role="search"')
    if (theme !== 'minimalist.ink') {
      expect(design).toContain(`aria-label="${bar.words.openMenu}"`)
      // The built-in product card: its heart sits inside `.ui-card`.
      expect(design).toMatch(/class="ui-card[^"]*"[\s\S]*?<button aria-label="Add to wishlist"/)
    }
    expect(bar.menu.map((m: { href: string }) => m.href)).toEqual(['/', '/products', ...preview().catalog.categories.map(c => `/categories/${c.slug}`)])
  }, 60_000)
})

describe('its metadata', () => {
  const meta = () => generateMetadata({ params: Promise.resolve({ token: TOKEN }), searchParams: Promise.resolve({}) })

  it('gives a link its picture, and keeps the page out of search engines and the link away from other sites', async () => {
    h.previewByToken.mockResolvedValue(preview({ language: 'de' }))
    const m = await meta()
    expect(m).toMatchObject({ title: 'Made-up Books', robots: { index: false, follow: false }, referrer: 'same-origin', description: 'So könnte der Onlineshop von Made-up Books aussehen.' })
    const [image] = m.openGraph!.images as { url: string }[]
    expect(image).toMatchObject({ url: `https://ecom.example${BASE}/picture?v=3`, width: 1200, height: 630 })
    // A new address once the photos are found, so the card is fetched again.
    h.previewByToken.mockResolvedValue(preview({ filling: true }))
    expect(((await meta()).openGraph!.images as { url: string }[])[0].url).toContain('?v=3f')
  })

  it('names no shop once it is gone', async () => {
    h.previewByToken.mockResolvedValue(null)
    expect(await meta()).toEqual({ robots: { index: false, follow: false }, referrer: 'same-origin', title: 'This preview is no longer here' })
  })
})
