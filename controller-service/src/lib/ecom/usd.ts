import { formatMoney } from '@jeffi/i18n'

// The approximate dollar figure shown beside a rupee price to visitors outside India. Plans are charged in rupees; this
// is a guide only, at the platform's daily rate (loadUsdInr in lib/billing/fx.ts).

/** Rupees in US dollars at `rate` rupees to the dollar. */
export const usdFromInr = (inr: number, rate: number): number => inr / rate

/** "$25" for 2,235 rupees at 88 to the dollar; cents only under ten dollars. */
export function usdText(inr: number, rate: number, locale = 'en'): string {
  const usd = usdFromInr(inr, rate)
  return formatMoney(usd, { currency: 'USD', locale, fractionDigits: usd >= 10 ? 0 : 2 })
}
