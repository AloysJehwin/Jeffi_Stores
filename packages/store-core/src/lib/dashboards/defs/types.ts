import type { FilterSpec } from '../types'

// What each number on an admin page is, once: a value of the catalog with the filters that make it that number, and
// the list it counts. A card that has one can be drawn, split, compared and watched like any card of the catalog.

export interface NumberDef {
  /** Catalog measure id. */
  m: string
  f?: FilterSpec[]
  /** The admin list behind the number ('/admin/orders?status=pending'); a click takes the card's dates along. */
  list?: string
}

/** A card that is not one number of the store's own data: read live from another service, a list, or worked out in code. */
export interface PageOnly {
  page: 'external' | 'list' | 'derived'
}

export type CardDef = NumberDef | PageOnly

/** Area key → card id (the React key, or i<place>) → what it is. */
export type AreaDefs = Record<string, Record<string, CardDef>>

export const isNumberDef = (d: CardDef | undefined): d is NumberDef => !!d && 'm' in d
