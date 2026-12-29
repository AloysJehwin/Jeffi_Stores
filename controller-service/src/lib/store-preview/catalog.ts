import { currencyDigits, isSupportedStoreCurrency } from '@jeffi/i18n'
import type { SampleCatalog } from '@/lib/site/data/types'
import type { StoreRegion } from '@/lib/region'
import { trustedMediaUrl } from '@/lib/shared/trusted-media'
import type { ShopTrade } from '@controller/lib/outreach/shops/model'
import { sampleInCurrency } from '@controller/lib/provisioning/sample-prices'
import { examplesFor, slugOf } from './examples'
import { OWN_PRODUCTS_ALONE, OWN_PRODUCTS_MAX, PRODUCTS_SHOWN, type PreviewProduct } from './model'

// The products of a store preview: the shop's own first, examples of its trade until the shelves look filled.

type Product = SampleCatalog['products'][number]
type Category = SampleCatalog['categories'][number]

const line = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')

const NUM = String.raw`\d{1,3}(?:[.,']\d{2,3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?`
const SIGN = String.raw`\p{Sc}|[Rr][Ss]\.?|[A-Z]{3}`
// A comma between two digits belongs to the number; "2 499" is one only after a separator.
const APART = new RegExp(String.raw`^(.*?\S)\s*(?:(?<!\d)[,;:|]|[,;:|](?=\s)|\t|\s[-–])\s*(${SIGN})?\s*(${NUM}|\d{1,3}(?: \d{3})+(?:[.,]\d{1,2})?)\s*(${SIGN}|/-)?$`, 'u')
const LAST = new RegExp(String.raw`^(.*?\S)\s+(${SIGN})?\s*(${NUM})\s*(${SIGN}|/-)?$`, 'u')
const wrongCode = (s: string | undefined) => /^[A-Z]{3}$/.test(s ?? '') && !isSupportedStoreCurrency(s!)

/**
 * Lines as typed in a form, one product each: "Cotton saree, 899", "Silk saree - ₹12,500", "Vase 19,99 €". A bare number
 * after a space is a price from 100 up or with decimals: "Pack of 5" has none.
 */
export function productLines(text: string): PreviewProduct[] {
  return text
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean)
    .map(l => {
      const apart = APART.exec(l)
      const [, name, before, digits, after] = apart ?? LAST.exec(l) ?? []
      const price = digits && !wrongCode(after) ? priceOf(digits) : null
      const size = wrongCode(before) ? ` ${before}` : ''
      const bare = !apart && !after && (!before || size)
      if (!price || (bare && price < 100 && !/[.,]\d{1,2}$/.test(digits))) return { name: l }
      return { name: `${name}${size}`, price }
    })
}

/** "1,299.50", "1.299,50", "1 299": the last separator with one or two digits after it is the decimal one. */
export function priceOf(text: string): number | null {
  const s = text.replace(/[\s']/g, '')
  const m = /^(.*?)(?:[.,](\d{1,2}))?$/.exec(s)
  const n = Number(`${(m?.[1] ?? '').replace(/[.,]/g, '') || '0'}.${m?.[2] ?? '0'}`)
  return Number.isFinite(n) && n > 0 ? n : null
}

/** One product of each shelf, then the next of each: the first few show the whole range. */
function acrossShelves(products: Product[]): Product[] {
  const place = new Map<string, number>()
  return products
    .map((p, i) => {
      const at = place.get(p.category) ?? 0
      place.set(p.category, at + 1)
      return { p, at, i }
    })
    .sort((a, b) => a.at - b.at || a.i - b.i)
    .map(x => x.p)
}

const NO_WORDS_YET = 'Your own words about this product go here.'

/** The shop's own products read back from its preview, to make it again with more of them. */
export const ownProductsOf = (catalog: SampleCatalog, own: number): PreviewProduct[] =>
  catalog.products.slice(0, own).map(p => ({
    name: p.name, price: p.price, category: catalog.categories.find(c => c.slug === p.category)?.name,
    description: p.description === NO_WORDS_YET ? null : p.description, picture: p.imageCredit ? null : p.images?.[0],
  }))

/** The preview's catalogue, prices in the shop's currency, and how many of its first products are the shop's own. */
export function previewCatalog(o: {
  name: string
  trade: ShopTrade
  city?: string | null
  logo?: string | null
  products?: PreviewProduct[]
  region: Pick<StoreRegion, 'currency' | 'isIndia'>
}): { catalog: SampleCatalog; own: number } {
  const examples = sampleInCurrency(examplesFor(o.trade, !o.region.isIndia), o.region.currency)
  const prices = examples.products.map(p => p.price).sort((a, b) => a - b)
  const digits = 10 ** currencyDigits(o.region.currency)
  const usual = prices[Math.floor(prices.length / 2)] ?? 0

  const shelves = new Map<string, Category>(examples.categories.map(c => [c.name.toLowerCase(), c]))
  const mine: Category[] = []
  const shelf = (name: string): string => {
    const known = shelves.get(name.toLowerCase())
    const c: Category = known ?? { slug: `${slugOf(name) || 'shelf'}${examples.categories.some(x => x.slug === slugOf(name)) ? '-2' : ''}`, name, parent: null, image: null }
    if (!known) shelves.set(name.toLowerCase(), c)
    if (!mine.includes(c)) mine.push(c)
    return c.slug
  }
  const taken = new Set<string>()
  const own = (o.products ?? [])
    .map(p => ({ ...p, name: line(p.name, 90) }))
    .filter(p => p.name)
    .slice(0, OWN_PRODUCTS_MAX)
    .map((p, i): Product => {
      let slug = slugOf(p.name).slice(0, 60) || `product-${i + 1}`
      while (taken.has(slug)) slug += '-2'
      taken.add(slug)
      const picture = trustedMediaUrl(p.picture)
      const price = typeof p.price === 'number' && p.price > 0 && p.price < 1e9 ? Math.round(p.price * digits) / digits : usual
      return {
        slug, name: p.name, price, category: shelf(line(p.category, 40) || 'Our products'), inStock: true, featured: true, photoQuery: p.name,
        description: line(p.description, 600) || NO_WORDS_YET, images: picture ? [picture] : [],
      }
    })

  const room = own.length >= OWN_PRODUCTS_ALONE ? 0 : own.length ? PRODUCTS_SHOWN - own.length : examples.products.length
  const filled = acrossShelves(examples.products.filter(p => !taken.has(p.slug))).slice(0, room)
  const products = [...own, ...(own.length ? filled : examples.products)]
  const used = new Set(products.map(p => p.category))
  const logo = trustedMediaUrl(o.logo)
  return {
    own: own.length,
    catalog: {
      ...examples,
      store: { name: o.name, ...(o.city ? { address: o.city } : {}), ...(logo ? { logo } : {}) },
      categories: [...mine, ...examples.categories.filter(c => used.has(c.slug) && !mine.includes(c))],
      products,
    },
  }
}
