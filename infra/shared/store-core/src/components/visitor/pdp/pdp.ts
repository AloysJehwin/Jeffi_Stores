import { TIME_ZONE, calendarDay, zonedToday } from '@jeffi/i18n'
import type { ShownPrior } from '@/lib/catalog/prior-price-shared'
import type { SoldPack } from '@jeffi/api-contracts/src/sold-as'

export const PDP_OPTIONS_ID = 'pdp-options'
export const PDP_BUY_BUTTONS_ID = 'pdp-buy-buttons'
export const PDP_REVIEWS_ID = 'reviews'

export interface PdpCard {
  id: string
  name: string
  slug: string
  hasVariants: boolean
  displayPrice: number
  /** The pack displayPrice is for, where only packs can be bought. */
  pack?: SoldPack | null
  mrp: number | null
  /** The 30-day prior price on displayPrice's basis (rule 4(13)). */
  priorPrice?: ShownPrior | null
  effectiveStock: number
  isDigital?: boolean
  primaryImage?: { image_url: string; thumbnail_url?: string; blurhash?: string | null } | null
}

export type StickyBarAction = 'add' | 'choose' | null

/** Items the cart accepts without a variant choice: no variants, in stock, not digital (Buy Now only). */
export function canAddDirectly(p: Pick<PdpCard, 'hasVariants' | 'effectiveStock' | 'isDigital'>): boolean {
  return !p.hasVariants && !p.isDigital && Number(p.effectiveStock) > 0
}

/** Mirrors the cart API: not before launch_date, not on or after discontinue_date, in the store's own days. */
export function purchasableNow(
  launchDate: string | Date | null | undefined,
  discontinueDate: string | Date | null | undefined,
  now: Date = new Date(),
  timeZone: string = TIME_ZONE
): boolean {
  const today = zonedToday(timeZone, now)
  if (launchDate && calendarDay(launchDate) > today) return false
  if (discontinueDate && calendarDay(discontinueDate) <= today) return false
  return true
}

/** What adding one of each costs: a pack with a least quantity goes in that many times. */
export function sumPrices(items: Pick<PdpCard, 'displayPrice' | 'pack'>[]): number {
  return items.reduce((cents, p) => cents + Math.round(Number(p.displayPrice) * Number(p.pack?.min_qty ?? 1) * 100), 0) / 100
}

export function stickyBarAction(s: {
  purchasable: boolean
  hasVariants: boolean
  variants: { stock_status: string }[]
  selectionInStock: boolean
  needsChoice: boolean
}): StickyBarAction {
  if (!s.purchasable) return null
  if (!s.hasVariants) return s.selectionInStock ? 'add' : null
  if (!s.variants.some(v => v.stock_status !== 'Out of Stock')) return null
  return s.needsChoice || !s.selectionInStock ? 'choose' : 'add'
}

export function scrollToId(id: string, block: ScrollLogicalPosition = 'start'): void {
  const el = document.getElementById(id)
  if (!el) return
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block })
}
