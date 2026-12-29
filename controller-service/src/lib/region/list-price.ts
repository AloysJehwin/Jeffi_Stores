// The regular price shown struck through above a plan's price: a round figure about 35% above what is charged, on every
// plan and in every currency (the founder's decision of 29 Dec 2026). Only shown; what is charged stays the price.
const SHARE_OFF = 0.35
// The round figures of each power of ten.
const ROUND = [1, 1.2, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 6, 7, 7.5, 8, 9, 10]

/** The round figure nearest to the price before 35% off (2,600 → 4,000); null when there is no price to put it over. */
export function listPrice(price: number): number | null {
  if (!Number.isFinite(price) || price <= 0) return null
  const before = price / (1 - SHARE_OFF)
  const unit = 10 ** Math.floor(Math.log10(before))
  let best = 0
  for (const r of ROUND) {
    const n = Math.round(r * unit * 100) / 100
    if (Math.abs(n - before) < Math.abs(best - before)) best = n
  }
  return best > price ? best : null
}

/** The share of `list` taken off to reach `price`: 0.35 for 2,600 of 4,000. */
export const shareOff = (price: number, list: number) => 1 - price / list
