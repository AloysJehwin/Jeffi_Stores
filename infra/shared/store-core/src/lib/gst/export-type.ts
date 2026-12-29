import 'server-only'
import type { PoolClient } from 'pg'
import { calculateGST, exportRate, isExportType, lutHolds, round2, type ExportType, type LetterOfUndertaking } from '@jeffi/gst'
import { INDIA_REGION, zonedToday } from '@jeffi/i18n'
import { queryMany } from '@/lib/shared/db'
import { getFeatureFlags } from '@/lib/catalog/site-controls'
import { chargesGst } from '@/lib/documents/doc-region'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { addressCountryCode, countryCodeFor } from '@/lib/shared/address-formats'

export const LUT_NUMBER_KEY = 'business_lut_number'
export const LUT_YEAR_KEY = 'business_lut_year'

/** What orders.export_type and orders.export_lut_no take. */
export interface ExportTerms {
  type: ExportType
  /** The letter's number; null for an export with IGST. */
  lutNo: string | null
}

/** The store's letter of undertaking (Settings → Site controls → Business). */
export async function storeLut(): Promise<LetterOfUndertaking> {
  const rows = await queryMany<{ key: string; value: string | null }>(`SELECT key, value FROM site_settings WHERE key IN ($1, $2)`, [LUT_NUMBER_KEY, LUT_YEAR_KEY])
  const of = (key: string) => rows.find(r => r.key === key)?.value?.trim() || null
  return { number: of(LUT_NUMBER_KEY), year: of(LUT_YEAR_KEY) }
}

/** How a sale that goes to this address is taxed: as an export under the letter of undertaking the store holds on that day
 *  ('lut'), or with IGST ('igst'). Null when it is none: an address in India or without a country, a store outside India or
 *  one that charges no GST. */
export async function exportTermsFor(
  address: { country?: string | null; country_code?: string | null } | null | undefined,
  now: Date = new Date()
): Promise<ExportTerms | null> {
  if (!(address?.country_code || address?.country)?.trim()) return null
  // A country our list doesn't know is not India.
  if (addressCountryCode(address, '?') === INDIA_REGION.country) return null
  const [region, flags] = await Promise.all([getStoreRegion(), getFeatureFlags()])
  if (!chargesGst(region) || !flags.gstEnabled) return null
  const lut = await storeLut()
  return lutHolds(lut, zonedToday(region.timeZone, now)) ? { type: 'lut', lutNo: lut.number! } : { type: 'igst', lutNo: null }
}

type Db = Pick<PoolClient, 'query'>

/** Makes the order just written an export, in its transaction. `goods` is what its lines cost, `total` what the buyer pays:
 *  the rest is the delivery charge, or a discount where it is less. */
export async function writeExport(db: Db, orderId: string, e: { terms: ExportTerms; country: string | null | undefined; goods: number; total: number }): Promise<void> {
  const rest = round2(e.total - e.goods)
  await db.query(
    `UPDATE orders SET export_type = $2, export_lut_no = $3, shipping_amount = $4, discount_amount = $5,
            shipping_address_snapshot = shipping_address_snapshot || jsonb_build_object('country_code', $6::text)
      WHERE id = $1`,
    [orderId, e.terms.type, e.terms.lutNo, Math.max(rest, 0), Math.max(-rest, 0), countryCodeFor(e.country)]
  )
  await taxExportRows(db, orderId, e.goods)
}

/** The last step of a transaction that wrote an export or changed its lines: its tax from its own rows, and its total.
 *  The delivery charge, less a discount, is part of the value of the goods (CGST Act s.15), so each line bears its share of
 *  it, at its own rate. `goods` counts the lines that match no product too: their rate isn't known, they bear no tax. */
export async function taxExportRows(db: Db, orderId: string, goods: number): Promise<number> {
  const o = (await db.query(`SELECT export_type, shipping_amount, discount_amount FROM orders WHERE id = $1`, [orderId])).rows[0]
  if (!isExportType(o?.export_type)) return goods
  const type: ExportType = o.export_type
  const extra = round2(Number(o.shipping_amount) - Number(o.discount_amount))
  const total = round2(goods + extra)
  const items = (await db.query(`SELECT id, total_price, gst_rate FROM order_items WHERE order_id = $1 ORDER BY total_price DESC, id`, [orderId])).rows
  let [sofar, given, igst] = [0, 0, 0]
  for (const i of items) {
    sofar += Number(i.total_price)
    const share = goods > 0 ? round2((extra * sofar) / goods) - given : 0
    given += share
    const rate = exportRate(type, Number(i.gst_rate) || 0)
    const tax = calculateGST(round2(Number(i.total_price) + share), rate, true)
    igst += tax.igst
    await db.query(
      `UPDATE order_items SET gst_rate = $2, taxable_amount = $3, igst_amount = $4, tax_amount = $4, cgst_amount = 0, sgst_amount = 0 WHERE id = $1`,
      [i.id, rate, tax.taxableAmount, tax.igst]
    )
  }
  await db.query(
    `UPDATE orders SET total_amount = $2, taxable_amount = $2 - $3::numeric, subtotal = $2 - $3::numeric - $4::numeric, tax_amount = $3,
            igst_amount = $3, cgst_amount = 0, sgst_amount = 0, is_igst = true WHERE id = $1`,
    [orderId, total, round2(igst), extra]
  )
  return total
}
