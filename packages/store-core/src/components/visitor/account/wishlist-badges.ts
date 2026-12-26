export interface WishlistBadgeInput {
  shownPrice: number
  shownInStock: boolean
  currentPrice: number | string | null
  inventoryInStock: boolean | null
  snapshotPrice: number | string | null
  snapshotInStock: boolean | null
}

export interface WishlistBadges {
  backInStock: boolean
  priceDrop: { was: number; pct: number } | null
}

/**
 * The wishlist snapshot is stamped when a product is saved, and refreshed by the price-drop / restock campaigns. `snapshotPrice`
 * is what the thing on the card (the lowest option, a whole pack) cost then, `currentPrice` what it costs today, both with GST.
 */
export function wishlistBadges(i: WishlistBadgeInput): WishlistBadges {
  const backInStock = i.snapshotInStock === false && i.inventoryInStock === true && i.shownInStock

  const snapshot = Number(i.snapshotPrice)
  const current = Number(i.currentPrice)
  let priceDrop: WishlistBadges['priceDrop'] = null
  if (snapshot > 0 && current > 0 && current < snapshot && i.shownPrice > 0) {
    const pct = Math.round(((snapshot - current) / snapshot) * 100)
    // The card may show the ex-GST price, so the old price is scaled onto the shown basis.
    if (pct >= 1) priceDrop = { was: Math.round(((i.shownPrice * snapshot) / current) * 100) / 100, pct }
  }
  return { backInStock, priceDrop }
}
