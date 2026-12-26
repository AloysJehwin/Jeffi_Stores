import 'server-only'
import { formatMoney } from '@jeffi/i18n'
import { getStoreRegion } from '@/lib/region/store-region-server'

/** A message's amount text: India's own formatter, unchanged; abroad the record's currency, else the store's. */
export async function amountText(india: (n: number) => string, currency?: string | null): Promise<(n: number) => string> {
  const region = await getStoreRegion().catch(() => null)
  if (!region || region.isIndia) return india
  const code = (currency ?? '').trim() || region.currency
  return n => formatMoney(Number(n) || 0, { currency: code, locale: 'en' })
}
