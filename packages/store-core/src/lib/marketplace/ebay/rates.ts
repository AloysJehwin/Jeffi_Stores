import { DEFAULT_CURRENCY } from '@jeffi/i18n'
import { AdapterUnavailableError } from '../adapter'

// The day's rate between an eBay site's currency and the store's. The platform keeps only the dollar against its own
// billing currency (lib/billing/fx.ts); for any other currency the store types a rate in the eBay settings. Without one
// the order is kept and read again, never given up.

/** Store currency for one unit of `from`. */
export type RateSource = (from: string, to: string) => Promise<number>

/** A rate staff typed for one currency of their sites: 1 `currency` = `rate` in the store's currency, typed on `on`. */
export interface TypedRate {
  rate: number
  on: string | null
}

export function parseTypedRates(raw: string | null | undefined): Record<string, TypedRate> {
  try {
    const v = JSON.parse(raw || '{}')
    const out: Record<string, TypedRate> = {}
    for (const [cur, r] of Object.entries(v && typeof v === 'object' ? v : {})) {
      const rate = Number((r as TypedRate)?.rate)
      if (/^[A-Z]{3}$/.test(cur) && rate > 0) out[cur] = { rate, on: typeof (r as TypedRate)?.on === 'string' ? (r as TypedRate).on : null }
    }
    return out
  } catch {
    return {}
  }
}

export const noRate = (from: string, to: string) =>
  new AdapterUnavailableError('ebay', `There is no exchange rate from ${from} to ${to}, so this eBay order is kept and read again. Type a rate for ${from} in the eBay settings.`)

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
  throw noRate(from, to)
}

/** The day's rate where there is one, else the rate typed in the eBay settings. */
export function ebayRateSource(fields: Record<string, string> | undefined, base: RateSource = defaultRateSource): RateSource {
  const typed = parseTypedRates(fields?.typed_rates)
  return async (from, to) => {
    try {
      return await base(from, to)
    } catch (e) {
      if (typed[from]) return typed[from].rate
      if (typed[to]) return 1 / typed[to].rate
      throw e instanceof AdapterUnavailableError ? e : noRate(from, to)
    }
  }
}
