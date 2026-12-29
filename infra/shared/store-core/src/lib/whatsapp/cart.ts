import 'server-only'
import { queryMany } from '@/lib/shared/db'
import { customerBaseUrl } from '@/lib/shared/customer-links'
import { smallestAmount, type BuyUnitRow } from '@/lib/catalog/smallest-buy'
import { unitInForce } from '@jeffi/api-contracts/src/selling-units'
import type { CatalogMatch } from '@/lib/support/inbox-types'
import type { CartPayload } from '@/lib/support/types'

// A WhatsApp cart names catalog items by retailer id = our SKU (the variant's sku when the product has variants, else
// the product's: lib/social/catalog.ts mapProductsToItems).

// An item's price there is that of the smallest amount that can be bought, so a pack sold from five up is five of them.
async function countItems(found: CatalogMatch[]): Promise<void> {
  if (!found.length) return
  const rows = await queryMany<BuyUnitRow & { product_id: string }>(
    `SELECT product_id::text, variant_id::text, sub_variant_id::text, unit, factor::text, is_base, dimension, min_qty::text, qty_step::text
       FROM product_units WHERE product_id = ANY($1::uuid[])`,
    [[...new Set(found.map(c => c.productId))]]
  ).catch(() => [])
  for (const c of found) {
    const units = (rows ?? []).filter(u => u.product_id === c.productId)
    const each = smallestAmount(units, c.variantId).pieces / (Number(unitInForce(units, c.variantId)?.factor) || 1)
    if (each > 1 && Number.isInteger(each)) c.each = each
  }
}

const num = (v: unknown) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))

/** Catalog data per retailer id (score 1: the customer picked it themselves). Unknown ids are absent. */
export async function catalogByRetailerId(ids: string[]): Promise<Map<string, CatalogMatch>> {
  const out = new Map<string, CatalogMatch>()
  const want = [...new Set(ids.filter(Boolean))]
  if (!want.length) return out
  const base = await customerBaseUrl().catch(() => '')
  const image = `(SELECT COALESCE(pi.thumbnail_url, pi.image_url) FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC NULLS LAST, pi.display_order ASC NULLS LAST LIMIT 1)`
  const variants = await queryMany<any>(
    `SELECT pv.id::text AS variant_id, p.id::text AS product_id, p.name, p.slug, pv.variant_name, pv.sku, pv.price::text AS price, pv.mrp::text AS mrp,
            pv.stock_status, pv.inventory_quantity::text AS qty, pv.unit, ${image} AS image_url
       FROM product_variants pv JOIN products p ON p.id = pv.product_id WHERE pv.sku = ANY($1::text[])`,
    [want]
  ).catch(() => [])
  for (const v of variants) {
    out.set(v.sku, {
      productId: v.product_id, variantId: v.variant_id, name: `${v.name} ${v.variant_name}`.trim(), sku: v.sku,
      price: num(v.price) ?? 0, mrp: num(v.mrp), stockStatus: v.stock_status ?? 'In Stock', stockQty: num(v.qty),
      unit: v.unit ?? null, imageUrl: v.image_url ?? null, url: `${base}/products/${encodeURIComponent(v.slug)}?sku=${encodeURIComponent(v.sku)}`, score: 1,
    })
  }
  const rest = want.filter(id => !out.has(id))
  const products = !rest.length ? [] : await queryMany<any>(
    `SELECT p.id::text AS product_id, p.name, p.slug, p.sku, p.base_price::text AS price, p.mrp::text AS mrp, p.stock_status,
            p.inventory_quantity::text AS qty, p.net_quantity_unit AS unit, ${image} AS image_url
       FROM products p WHERE p.sku = ANY($1::text[])`,
    [rest]
  ).catch(() => [])
  for (const p of products) {
    out.set(p.sku, {
      productId: p.product_id, variantId: null, name: p.name, sku: p.sku,
      price: num(p.price) ?? 0, mrp: num(p.mrp), stockStatus: p.stock_status ?? 'In Stock', stockQty: num(p.qty),
      unit: p.unit ?? null, imageUrl: p.image_url ?? null, url: `${base}/products/${encodeURIComponent(p.slug)}`, score: 1,
    })
  }
  await countItems([...out.values()])
  return out
}

/** Fill each cart line from the catalog and total it (qty x the price the customer's cart showed); unmatched lines keep nulls. */
export async function resolveCart(cart: CartPayload): Promise<CartPayload> {
  const found = await catalogByRetailerId(cart.items.map(i => i.retailerId))
  const items = cart.items.map(i => {
    const c = found.get(i.retailerId)
    return c ? { ...i, productId: c.productId, variantId: c.variantId, name: c.name, sku: c.sku, imageUrl: c.imageUrl, ...(c.each && { each: c.each }) } : i
  })
  const priced = items.filter(i => i.price != null)
  const total = priced.length ? Math.round(priced.reduce((s, i) => s + i.quantity * (i.price as number), 0) * 100) / 100 : null
  return { ...cart, items, total }
}
