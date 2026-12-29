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

/** A SKU renamed in the store: its eBay offers follow, so the next push finds them under the new one. */
async function followRenamedSkus(): Promise<void> {
  await query(
    `UPDATE ebay_offers o SET our_sku = cur.sku, updated_at = now()
       FROM (SELECT o2.our_sku AS old, o2.site, COALESCE(sv.sku, v.sku, p.sku) AS sku
               FROM ebay_offers o2
               JOIN products p ON p.id = o2.product_id
               LEFT JOIN product_variants v ON v.id = o2.variant_id
               LEFT JOIN product_sub_variants sv ON sv.id = o2.sub_variant_id) cur
      WHERE o.our_sku = cur.old AND o.site = cur.site AND COALESCE(cur.sku, '') <> '' AND cur.sku <> o.our_sku
        AND NOT EXISTS (SELECT 1 FROM ebay_offers x WHERE x.our_sku = cur.sku AND x.site = o.site)`,
  )
}

export async function skuRows(site?: string): Promise<SkuRow[]> {
  await followRenamedSkus()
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
    // A number sent here (0 for a unit taken off) is what eBay shows: the shared push learns it, so choosing the unit again sends the right number.
    if (r.quantity != null)
      await query(
        `UPDATE marketplace_inventory_state s SET pushed_qty = $2, pushed_at = now(), updated_at = now()
           FROM ebay_offers o
          WHERE o.offer_id = $1 AND s.channel = 'ebay' AND s.product_id = o.product_id
            AND s.variant_id IS NOT DISTINCT FROM o.variant_id AND s.sub_variant_id IS NOT DISTINCT FROM o.sub_variant_id`,
        [r.offerId, r.quantity],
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

/** The rate an eBay order was first kept at, when it is still in that currency. */
export async function storedRate(externalOrderId: string, currency: string): Promise<number | null> {
  const r = await queryOne<{ rate: string | null }>(
    `SELECT o.exchange_rate::text AS rate FROM marketplace_orders m JOIN orders o ON o.id = m.order_id
      WHERE m.channel = 'ebay' AND m.external_order_id = $1 AND o.foreign_currency = $2`,
    [externalOrderId, currency],
  )
  return r?.rate ? Number(r.rate) : null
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

/** Products with a row on eBay: the ones a price and stock run reads. */
export async function offeredProductIds(): Promise<string[]> {
  const rows = await queryMany<{ product_id: string }>(`SELECT DISTINCT product_id::text FROM ebay_offers WHERE offer_id IS NOT NULL`)
  return rows.map(r => r.product_id)
}

/** Of these SKUs, the ones the store no longer lists on eBay (product choice): their stock goes out as 0. */
export async function stoppedSkus(ourSkus: string[]): Promise<Set<string>> {
  if (!ourSkus.length) return new Set()
  const rows = await queryMany<{ our_sku: string; product_id: string; variant_id: string | null; sub_variant_id: string | null }>(
    `SELECT DISTINCT our_sku, product_id::text, variant_id::text, sub_variant_id::text FROM ebay_offers WHERE our_sku = ANY($1::text[])`,
    [ourSkus],
  )
  if (!rows.length) return new Set()
  const { loadProductGate } = await import('@/lib/channels/product-choice')
  const gate = await loadProductGate('ebay', [...new Set(rows.map(r => r.product_id))])
  return new Set(rows.filter(r => !gate.allows(r.product_id, r.variant_id, r.sub_variant_id)).map(r => r.our_sku))
}

/** What is listed now, per site: items and their value at the last price eBay took, for the selling limit. */
export async function listedTotals(): Promise<{ site: string; quantity: number; amount: number }[]> {
  const rows = await queryMany<{ site: string; quantity: string; amount: string }>(
    `SELECT site, COALESCE(SUM(sent_quantity), 0)::text AS quantity, COALESCE(SUM(sent_quantity * sent_price), 0)::text AS amount
       FROM ebay_offers WHERE status = 'listed' AND offer_id IS NOT NULL GROUP BY site`,
  )
  return rows.map(r => ({ site: r.site, quantity: Number(r.quantity), amount: Number(r.amount) }))
}

export async function ourSkusFor(ebaySkus: string[]): Promise<Map<string, string>> {
  if (!ebaySkus.length) return new Map()
  const rows = await queryMany<{ ebay_sku: string; our_sku: string }>(`SELECT ebay_sku, our_sku FROM ebay_offers WHERE ebay_sku = ANY($1::text[])`, [ebaySkus])
  return new Map(rows.map(r => [r.ebay_sku, r.our_sku]))
}

/** The console's listing row of each unit (one per unit, whatever the sites): live once a site listed it. Its
 *  marketplace SKU is ours, so the shared stock push and order matching go by it; eBay's per-site SKUs map back. */
export async function saveListingRows(rows: { productId: string; variantId: string | null; subVariantId: string | null; ourSku: string; listingId: string | null; price: number | null; issues: string[] }[]): Promise<void> {
  for (const r of rows) {
    await query(
      `INSERT INTO marketplace_listings (channel, product_id, variant_id, sub_variant_id, our_sku, marketplace_sku, listing_ref, status, issues, listed_price, synced_at)
       VALUES ('ebay', $1, $2, $3, $4, $4, $5, $6, $7::jsonb, $8, now())
       ON CONFLICT (channel, product_id, COALESCE(variant_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(sub_variant_id, '00000000-0000-0000-0000-000000000000'::uuid))
       DO UPDATE SET our_sku = EXCLUDED.our_sku, marketplace_sku = EXCLUDED.marketplace_sku,
         listing_ref = COALESCE(EXCLUDED.listing_ref, marketplace_listings.listing_ref),
         status = CASE WHEN EXCLUDED.status = 'live' OR marketplace_listings.status <> 'live' THEN EXCLUDED.status ELSE marketplace_listings.status END,
         issues = EXCLUDED.issues, listed_price = COALESCE(EXCLUDED.listed_price, marketplace_listings.listed_price), synced_at = now(), updated_at = now()`,
      [r.productId, r.variantId, r.subVariantId, r.ourSku, r.listingId, r.listingId ? 'live' : 'rejected', JSON.stringify(r.issues), r.price],
    )
  }
}

/** Sites whose returns poll failed last time, with eBay's words; a site that works again leaves the list. */
export async function noteReturnsPoll(site: string, failure: string | null): Promise<void> {
  await query(
    `INSERT INTO site_settings (key, value, updated_at) VALUES ('ebay_returns_poll', $1, now())
     ON CONFLICT (key) DO UPDATE SET value = (COALESCE(NULLIF(site_settings.value, ''), '{}')::jsonb - $2::text || $1::jsonb)::text, updated_at = now()`,
    [JSON.stringify(failure ? { [site]: failure.slice(0, 300) } : {}), site]
  )
}

export async function failedReturnPolls(): Promise<Record<string, string>> {
  const v = await queryOne<{ value: string }>(`SELECT value FROM site_settings WHERE key = 'ebay_returns_poll'`)
  try {
    return JSON.parse(v?.value || '{}')
  } catch {
    return {}
  }
}
