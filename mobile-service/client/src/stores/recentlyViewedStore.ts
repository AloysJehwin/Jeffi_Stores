import { create } from 'zustand'
import type { SoldPack } from '../../../../infra/shared/api-contracts/src/sold-as'

// In-memory mirror of the web's localStorage 'jeffi_recently_viewed' list (components/visitor/RecentlyViewed.tsx).

export interface RecentProduct {
  id: string
  name: string
  slug: string
  price: number
  /** price is the lowest of its options. */
  hasVariants?: boolean
  /** Sold only by the pack: price and mrp are one pack's. */
  pack?: SoldPack
  mrp?: number | null
  brand?: string | null
  inStock?: boolean
  digital?: boolean
  image: string | null
  categoryId?: string | null
}

const MAX_ITEMS = 7

interface RecentlyViewedState {
  items: RecentProduct[]
  push: (product: RecentProduct) => void
}

export const useRecentlyViewedStore = create<RecentlyViewedState>(set => ({
  items: [],
  push: product => set(s => ({ items: [product, ...s.items.filter(p => p.id !== product.id)].slice(0, MAX_ITEMS) })),
}))

/** The web's trackRecentlyViewed: newest first, de-duplicated, capped at 7. */
export const pushRecentlyViewed = (product: RecentProduct) => useRecentlyViewedStore.getState().push(product)
