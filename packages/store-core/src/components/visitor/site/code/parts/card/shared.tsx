import { Plus, ShoppingBag, ShoppingCart } from 'lucide-react'
import type { useTranslations } from 'next-intl'
import type { ShownPrior } from '@/lib/catalog/prior-price-shared'
import type { SoldPack } from '@jeffi/api-contracts/src/sold-as'
import type { ProductView } from '@/lib/site/data/types'

// What the card parts share between the server look-alikes (marks.tsx) and the live buttons (CardActions.tsx).

/** The plain fields the card's buttons need (a server-to-client prop, so nothing else of the product travels). */
export interface CardProduct {
  id: string
  slug: string
  name: string
  image: string | null
  brand: string | null
  category: string | null
  price: number
  pack?: SoldPack
  mrp: number | null
  discountPct: number
  prior?: ShownPrior
  inStock: boolean
  hasVariants: boolean
  isDigital: boolean
}

/** A product from a render function or the card's parameter, or null when the value is not one. */
export function cardProduct(v: unknown): CardProduct | null {
  const p = v as Partial<ProductView> | null
  if (!p || typeof p !== 'object' || typeof p.id !== 'string' || typeof p.slug !== 'string' || typeof p.name !== 'string') return null
  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    image: typeof p.image === 'string' ? p.image : null,
    brand: typeof p.brand === 'string' ? p.brand : null,
    category: typeof p.category === 'string' ? p.category : null,
    price: Number(p.price?.value) || 0,
    ...(p.pack ? { pack: p.pack } : {}),
    mrp: p.mrp && Number(p.mrp.value) > 0 ? Number(p.mrp.value) : null,
    discountPct: Number(p.discountPct) || 0,
    prior: p.prior && Number(p.prior.value) > 0 ? { price: Number(p.prior.value), since: typeof p.prior.since === 'string' ? p.prior.since : null } : undefined,
    inStock: p.inStock !== false,
    hasVariants: !!p.hasVariants,
    isDigital: !!p.isDigital,
  }
}

/** The button's words when the design gives none: what a tap does for this product. */
export const quickAddText = (p: CardProduct) => (!p.inStock ? 'Sold out' : p.hasVariants ? 'Choose options' : p.isDigital ? 'Buy now' : 'Add to cart')

// The built-in words, translated at draw time; a design's own words stay as written.
// i18n-keys: storefront.siteProduct.card.*
const BUILT_IN = new Map([['Sold out', 'soldOut'], ['Choose options', 'chooseOptions'], ['Buy now', 'buyNow'], ['Add to cart', 'addToCart'], ['In stock', 'inStock']])
export const cardWord = (s: string, t: ReturnType<typeof useTranslations>) => {
  const key = BUILT_IN.get(s)
  return key ? t(key) : s
}

/**
 * A card button's classes, kept above the card's stretched link (z-10). `relative` gives the z-index a stacking context,
 * but only when the AI's base classes don't position the button themselves: next to an AI `absolute` it would win (both
 * are app utilities, `relative` later) and drop a corner button into the flow. A breakpoint's `md:absolute` still wins.
 */
export const aboveLink = (cls: string): string => (/(^|\s)!?(absolute|fixed|sticky|relative)(?=\s|$)/.test(cls) ? `z-10 ${cls}` : `relative z-10 ${cls}`)

/**
 * A card button's icon beside its words, both centred, when its classes name no display: the base styles make an svg a
 * block, so in a plain button the icon stands on a line of its own. Alignment or a gap the classes name stays theirs.
 */
export const iconRow = (cls: string): string => {
  if (/(^|\s)!?(block|inline-block|inline|flex|inline-flex|grid|inline-grid|contents|hidden|table|flow-root)(?=\s|$)/.test(cls)) return cls
  const lacks = (family: string) => !new RegExp(`(^|\\s)!?${family}-`).test(cls)
  const row = ['inline-flex', lacks('items') && 'items-center', lacks('justify') && 'justify-center', lacks('gap') && 'gap-2']
  return `${row.filter(Boolean).join(' ')} ${cls}`
}

export const QUICK_ADD_CLASS =
  'ui-btn inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-primary-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-primary-700 disabled:opacity-60'
export const WISHLIST_CLASS =
  'ui-btn inline-flex h-10 w-10 items-center justify-center rounded-full border border-border-default bg-surface text-foreground-muted transition-colors hover:text-red-500 aria-pressed:text-red-500'

export type CardIconName = 'none' | 'plus' | 'cart' | 'bag'
const ICONS = { plus: Plus, cart: ShoppingCart, bag: ShoppingBag } as const

export function CardIcon({ name }: { name: CardIconName }) {
  if (name === 'none') return null
  const Icon = ICONS[name]
  return <Icon aria-hidden strokeWidth={2} className="h-[1.1em] w-[1.1em] shrink-0" />
}
