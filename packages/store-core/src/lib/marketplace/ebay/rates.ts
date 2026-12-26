import { DEFAULT_CURRENCY } from '@jeffi/i18n'
import { EbayError } from './client'

// The day's rate between an eBay site's currency and the store's. The platform keeps only the dollar against its own
// billing currency today (lib/billing/fx.ts); every other pair needs a source set here, in one place. A missing rate
// parks the order with a sentence instead of guessing.

/** Store currency for one unit of `from`. */
export type RateSource = (from: string, to: string) => Promise<number>

export const defaultRateSource: RateSource = async (from, to) => {
  if (from === to) return 1
  if (from === 'USD' || to === 'USD') {
    const other = from === 'USD' ? to : from
    if (other === DEFAULT_CURRENCY) {
      const { loadUsdInr } = await import('@/lib/billing/fx')
      const { rate } = await loadUsdInr()
      if (rate > 0) return from === 'USD' ? rate : 1 / rate
    }
  }
  throw new EbayError(`There is no exchange rate from ${from} to ${to} today, so this eBay order waits. It is tried again with the next sync.`, 0)
}
