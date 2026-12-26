import { query, queryMany, queryOne } from '@/lib/shared/db'
import type { SkuRow } from './listing'
import type { CustomsRef, EbayNormalizedOrder, EbayShipTo } from './orders'
import type { PriceStockRow } from './pricing'

// eBay's own tables (admin-service/database/tables/ebay.sql): our SKU per site, the category staff
// confirmed, and the buyer's label data kept apart from the order so a deletion notice removes only that.

export interface OfferRow extends SkuRow {
  productId: string
  variantId?: string | null
  subVariantId?: string | null
  listingId?: string | null
  status?: 'draft' | 'listed' | 'ended' | 'refused'
  issues?: string[]
}

export async function skuRows(site?: string): Promise<SkuRow[]> {
  const rows = await queryMany<{ our_sku: string; site: string; ebay_sku: string; offer_id: string | null }>(
    `SELECT our_sku, site, ebay_sku, offer_id FROM ebay_offers WHERE ($1::text IS NULL OR site = $1) ORDER BY our_sku, site`,
    [site ?? null],
  )
  return rows.map(r => ({ ourSku: r.our_sku, site: r.site, ebaySku: r.ebay_sku, offerId: r.offer_id }))
}

export async function takenSkus(): Promise<Set<string>> {
  const rows = await queryMany<{ ebay_sku: string }>(`SELECT ebay_sku FROM ebay_offers`)
  return new Set(rows.map(r => r.ebay_sku))
}

export async function saveOfferRows(rows: OfferRow[]): Promise<void> {
  for (const r of rows) {
    await query(
      `INSERT INTO ebay_offers (product_id, variant_id, sub_variant_id, our_sku, site, ebay_sku, offer_id, listing_id, status, issues)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)
       ON CONFLICT (our_sku, site) DO UPDATE SET
         ebay_sku = EXCLUDED.ebay_sku,
         offer_id = COALESCE(EXCLUDED.offer_id, ebay_offers.offer_id),
         listing_id = COALESCE(EXCLUDED.listing_id, ebay_offers.listing_id),
         status = EXCLUDED.status, issues = EXCLUDED.issues, updated_at = now()`,
      [r.productId, r.variantId ?? null, r.subVariantId ?? null, r.ourSku, r.site, r.ebaySku, r.offerId ?? null, r.listingId ?? null, r.status ?? 'draft', JSON.stringify(r.issues ?? [])],
    )
  }
}

/** A price typed for one option on one site; null hands it back to the site's rule. */
export async function setTypedPrice(ourSku: string, site: string, price: number | null): Promise<boolean> {
  const res = await query(`UPDATE ebay_offers SET typed_price = $3, updated_at = now() WHERE our_sku = $1 AND site = $2`, [ourSku, site, price])
  return (res.rowCount ?? 0) > 0
}

export async function typedPrices(site: string): Promise<Map<string, number>> {
  const rows = await queryMany<{ our_sku: string; typed_price: string }>(`SELECT our_sku, typed_price FROM ebay_offers WHERE site = $1 AND typed_price IS NOT NULL`, [site])
  return new Map(rows.map(r => [r.our_sku, Number(r.typed_price)]))
}

/** What eBay last accepted, by offer id, so only changes are sent. */
export async function lastSent(site?: string): Promise<Map<string, { quantity: number | null; price: number | null }>> {
  const rows = await queryMany<{ offer_id: string; sent_quantity: number | null; sent_price: string | null }>(
    `SELECT offer_id, sent_quantity, sent_price FROM ebay_offers WHERE offer_id IS NOT NULL AND ($1::text IS NULL OR site = $1)`,
    [site ?? null],
  )
  return new Map(rows.map(r => [r.offer_id, { quantity: r.sent_quantity, price: r.sent_price == null ? null : Number(r.sent_price) }]))
}

export async function recordSent(rows: PriceStockRow[]): Promise<void> {
  for (const r of rows) {
    await query(
      `UPDATE ebay_offers SET sent_quantity = COALESCE($2, sent_quantity), sent_price = COALESCE($3, sent_price),
         currency = COALESCE($4, currency), sent_at = now(), updated_at = now() WHERE offer_id = $1`,
      [r.offerId, r.quantity ?? null, r.price?.value ?? null, r.price?.currency ?? null],
    )
  }
}

export interface CategoryChoice {
  ebayCategoryId: string
  ebayCategoryName: string | null
  aspects: unknown[]
  condition: string | null
}

export async function categoryChoice(categoryId: string | null, site: string): Promise<CategoryChoice | null> {
  const row = await queryOne<{ ebay_category_id: string; ebay_category_name: string | null; aspects: unknown[]; condition: string | null }>(
    `SELECT ebay_category_id, ebay_category_name, aspects, condition FROM ebay_category_choices WHERE category_id IS NOT DISTINCT FROM $1 AND site = $2`,
    [categoryId, site],
  )
  return row ? { ebayCategoryId: row.ebay_category_id, ebayCategoryName: row.ebay_category_name, aspects: row.aspects ?? [], condition: row.condition } : null
}

export async function saveCategoryChoice(categoryId: string | null, site: string, choice: CategoryChoice): Promise<void> {
  await query(`DELETE FROM ebay_category_choices WHERE category_id IS NOT DISTINCT FROM $1 AND site = $2`, [categoryId, site])
  await query(
    `INSERT INTO ebay_category_choices (category_id, site, ebay_category_id, ebay_category_name, aspects, condition) VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
    [categoryId, site, choice.ebayCategoryId, choice.ebayCategoryName, JSON.stringify(choice.aspects ?? []), choice.condition],
  )
}

export async function saveContact(orderId: string, shipTo: EbayShipTo | null, buyerRef: string | null, customs: CustomsRef[]): Promise<void> {
  const t = shipTo
  await query(
    `INSERT INTO ebay_order_contacts (order_id, buyer_ref, full_name, address_line1, address_line2, city, state, postal_code, country, phone, email, ship_to_reference, customs)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb)
     ON CONFLICT (order_id) DO UPDATE SET
       full_name = EXCLUDED.full_name, address_line1 = EXCLUDED.address_line1, address_line2 = EXCLUDED.address_line2,
       city = EXCLUDED.city, state = EXCLUDED.state, postal_code = EXCLUDED.postal_code, country = EXCLUDED.country,
       phone = EXCLUDED.phone, email = EXCLUDED.email, ship_to_reference = EXCLUDED.ship_to_reference, customs = EXCLUDED.customs, updated_at = now()
     WHERE ebay_order_contacts.buyer_ref IS NOT NULL`,
    [orderId, buyerRef, t?.fullName ?? null, t?.line1 ?? null, t?.line2 ?? null, t?.city ?? null, t?.state ?? null, t?.postalCode ?? null, t?.country ?? null, t?.phone ?? null, t?.email ?? null, t?.referenceId ?? null, JSON.stringify(customs)],
  )
}

export interface OrderContact {
  shipTo: EbayShipTo
  customs: CustomsRef[]
  forgotten: boolean
}

export async function contactFor(orderId: string): Promise<OrderContact | null> {
  const r = await queryOne<any>(`SELECT * FROM ebay_order_contacts WHERE order_id = $1`, [orderId])
  if (!r) return null
  return {
    shipTo: { fullName: r.full_name, line1: r.address_line1, line2: r.address_line2, city: r.city, state: r.state, postalCode: r.postal_code, country: r.country, phone: r.phone, email: r.email, referenceId: r.ship_to_reference },
    customs: Array.isArray(r.customs) ? r.customs : [],
    forgotten: r.buyer_ref == null,
  }
}

/** An eBay account deletion: the buyer's name, street, phone and mail go; city, region, postcode and
 *  country stay with the order for tax, like the order and its invoice. A later poll can't bring them back
 *  (saveContact skips forgotten rows). */
export async function forgetBuyer(buyerRef: string): Promise<number> {
  const res = await query(
    `UPDATE ebay_order_contacts SET buyer_ref = NULL, full_name = NULL, address_line1 = NULL, address_line2 = NULL,
       phone = NULL, email = NULL, updated_at = now() WHERE buyer_ref = $1`,
    [buyerRef],
  )
  return res.rowCount ?? 0
}

/** After the order is written: the currency the buyer paid in, beside the store's, and the label data apart. */
export async function recordOrderExtras(orderId: string, o: Pick<EbayNormalizedOrder, 'ebay'>): Promise<void> {
  const e = o.ebay
  const abroad = e.foreign.currency !== e.storeCurrency
  await query(
    `UPDATE orders SET foreign_currency = $2, foreign_total = $3, exchange_rate = $4 WHERE id = $1`,
    [orderId, abroad ? e.foreign.currency : null, abroad ? e.foreign.total : null, abroad ? e.rate : null],
  )
  await saveContact(orderId, e.shipTo, e.buyerRef, e.customs)
}

/** For documents of any order (`o` is the alias of orders): the eBay buyer's full address for our courier's label,
 *  null for other orders and once the buyer was forgotten (the order's own copy with the town is used then). */
export const ebayAddressSql = (o: string) =>
  `(SELECT jsonb_build_object('full_name', c.full_name, 'address_line1', c.address_line1, 'address_line2', c.address_line2, 'city', c.city,
      'state', c.state, 'postal_code', c.postal_code, 'country_code', c.country, 'phone', c.phone)
      FROM ebay_order_contacts c WHERE c.order_id = ${o}.id AND c.full_name IS NOT NULL)`

/** A document row read with ebayAddressSql AS ebay_address: the eBay address for the label where there is one. */
export function withEbayAddress<T extends { shipping_address?: unknown; ebay_address?: unknown }>(row: T): Omit<T, 'ebay_address'> {
  const { ebay_address, ...rest } = row
  return ebay_address ? { ...rest, shipping_address: ebay_address } : rest
}

/** Select-list columns customs_refs (IOSS, UK VAT, …) and ship_to_reference (eBay's warehouse) for the parcel. */
export const ebayParcelSql = (o: string) =>
  `(SELECT c.customs FROM ebay_order_contacts c WHERE c.order_id = ${o}.id) AS customs_refs,
   (SELECT c.ship_to_reference FROM ebay_order_contacts c WHERE c.order_id = ${o}.id) AS ship_to_reference`

/** At first connect nothing is listed on eBay until staff choose it; a rule the store already set is kept. */
export async function waitForChoice(): Promise<void> {
  await query(`INSERT INTO site_settings (key, value, updated_at) VALUES ('ebay_new_products', 'wait', now()) ON CONFLICT (key) DO NOTHING`)
}
