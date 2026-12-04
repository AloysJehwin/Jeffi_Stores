import 'server-only'
import { queryMany } from '@/lib/shared/db'
import { customerBaseUrl } from '@/lib/shared/customer-links'
import type { CatalogMatch } from '@/lib/support/inbox-types'
import type { CartPayload } from '@/lib/support/types'

// A WhatsApp cart names catalog items by retailer id = our SKU (the variant's sku when the product has variants, else
// the product's: lib/social/catalog.ts mapProductsToItems).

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
  if (!rest.length) return out
  const products = await queryMany<any>(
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
  return out
}

/** Fill each cart line from the catalog and total it (qty x the price the customer's cart showed); unmatched lines keep nulls. */
export async function resolveCart(cart: CartPayload): Promise<CartPayload> {
  const found = await catalogByRetailerId(cart.items.map(i => i.retailerId))
  const items = cart.items.map(i => {
    const c = found.get(i.retailerId)
    return c ? { ...i, productId: c.productId, variantId: c.variantId, name: c.name, sku: c.sku, imageUrl: c.imageUrl } : i
  })
  const priced = items.filter(i => i.price != null)
  const total = priced.length ? Math.round(priced.reduce((s, i) => s + i.quantity * (i.price as number), 0) * 100) / 100 : null
  return { ...cart, items, total }
}
