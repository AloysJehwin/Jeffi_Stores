import 'server-only'
import { bookItem, type Money } from '@jeffi/pricing'
import { controlPlanePool } from '@/lib/tenant-registry'
import { HOME_COUNTRY, normalCountry } from './signup-countries'
import { planPricesFor } from './plan-prices'
import type { AddonLineId, UnitId } from './plan-price-book'

// What one item costs, with its currency: a Showcase month (hosting, languages), a custom design, a picture, an AI change,
// or any other line or use of the price book. What shows a price and what charges it both ask here, so the two agree.

export type PriceItemId = AddonLineId | UnitId

async function countryOf(tenantId: string): Promise<string> {
  const { rows } = await controlPlanePool().query<{ country: string | null }>('SELECT country FROM tenants WHERE id = $1', [tenantId])
  return normalCountry(rows[0]?.country) || HOME_COUNTRY
}

/** The country a price is read for: the one given, else the workspace's, else India. */
export async function priceCountry(where: { tenantId?: string | null; country?: string | null }): Promise<string> {
  return normalCountry(where.country) || (where.tenantId ? await countryOf(where.tenantId) : HOME_COUNTRY)
}

/**
 * The price now: India's in rupees, GST in it. Abroad the country's own price once it is confirmed and billing charges its
 * currency; until then rupees, as the plans show them. With `tenantId` that workspace's country (unless `country` is given)
 * and the version of the prices it pays. Null when the book has no such price.
 */
export async function itemPriceFor(id: PriceItemId, where: { tenantId?: string | null; country?: string | null } = {}): Promise<Money | null> {
  return bookItem(await planPricesFor(await priceCountry(where), { tenantId: where.tenantId || null }), id)
}
