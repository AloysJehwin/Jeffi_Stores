// Product-data rules shared by the Merchant API mapper and the public XML feed.

export const MAX_TITLE = 150

// Google: identifiers exist only with a GTIN, or an MPN together with a brand. A brand alone is not one.
export function hasIdentifiers(gtin: unknown, mpn: unknown, brand: string): boolean {
  return !!(gtin || (mpn && brand))
}

// The struck "was" price of a sale. Rule 4(13) (E-Commerce Rules, from 2027-01-01) wants the item's lowest price
// of the last 30 days beside any reduction, and a feed carries one reference price, so a recorded `prior` is the
// reference and a sale shows only below it; without one, MRP.
// A reference at or below the selling price is never advertised.
export function listedPrices(selling: number, mrp: number | null, prior?: number | null): { price: number; salePrice: number | null } {
  const ref = prior !== undefined ? prior : mrp
  const price = ref != null && ref > selling ? ref : selling
  return { price, salePrice: price > selling ? selling : null }
}

export function clipTitle(title: string): string {
  return title.length > MAX_TITLE ? title.slice(0, MAX_TITLE - 1).trimEnd() + '…' : title
}
