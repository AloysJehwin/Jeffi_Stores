import 'server-only'
import { queryMany, queryOne } from '@/lib/shared/db'
import { VARIANT_MIN_PRICE_SQL } from '@/lib/queries'
import { PRICE_VARIES_SQL, SOLD_PACK_SQL, SOLD_PRICE_SQL } from '@/lib/queries/shared'
import { sellingUnitPrice } from '@jeffi/api-contracts/src/selling-units'
import { boughtUnit } from '@/lib/catalog/bought-unit'
import { findSimilarProductIds } from '@/lib/shared/rag'
import { buildProductSearchClause } from '@/lib/catalog/search'
import { storeBaseUrlAsync } from '@/lib/catalog/brand'
import type { CatalogMatch } from '../inbox-types'

const COLS = `p.id::text, p.name, p.slug, p.sku, p.mrp::float AS mrp, p.stock_status, p.is_active,
  COALESCE(NULLIF(${VARIANT_MIN_PRICE_SQL}, 0), p.base_price)::float AS price,
  (${SOLD_PRICE_SQL})::numeric(12,2)::float AS sold_price, ${SOLD_PACK_SQL} AS sold_pack, ${PRICE_VARIES_SQL} AS price_varies,
  COALESCE((SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC NULLS LAST, pi.display_order, pi.created_at LIMIT 1), p.image_url) AS image_url`

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('rag-timeout')), ms)
    p.then(
      v => { clearTimeout(t); resolve(v) },
      e => { clearTimeout(t); reject(e) }
    )
  })
}

/** Semantic search first (vector store), then keyword + fuzzy, like the customer assistant. */
async function productIdsFor(q: string, limit: number): Promise<string[]> {
  const ids: string[] = []
  try {
    const similar = await withTimeout(findSimilarProductIds(q, limit * 3), 6000)
    const variantIds: string[] = []
    for (const r of similar) {
      if (r.matchedVia === 'products' && r.productId && !ids.includes(r.productId)) ids.push(r.productId)
      else if (r.matchedVia === 'product_variants' && r.variantId) variantIds.push(r.variantId)
    }
    if (variantIds.length) {
      const vp = await queryMany<{ product_id: string }>(`SELECT product_id::text FROM product_variants WHERE id = ANY($1::uuid[])`, [variantIds])
      for (const r of vp) if (!ids.includes(r.product_id)) ids.push(r.product_id)
    }
  } catch {
    /* vector store down: keyword search below */
  }
  if (!ids.length) {
    const sc = buildProductSearchClause(q, 'p.name', 'p.sku', 'p.search_vector', 1)
    const rows = await queryMany<{ id: string }>(
      `SELECT p.id::text FROM products p WHERE p.is_active = TRUE AND ${sc.clause} ORDER BY similarity(p.name, $${sc.nextIdx}::text) DESC LIMIT $${sc.nextIdx + 1}`,
      [...sc.params, q, limit * 2]
    )
    for (const r of rows) if (!ids.includes(r.id)) ids.push(r.id)
  }
  return ids.slice(0, limit)
}

function toMatch(r: any, base: string, score: number): CatalogMatch {
  return {
    productId: r.id,
    variantId: null,
    name: r.name,
    sku: r.sku ?? null,
    price: Number(r.price ?? 0),
    asked: { price: Number(r.sold_price ?? r.price ?? 0), varies: !!r.price_varies, pack: r.sold_pack ?? null },
    mrp: r.mrp != null && Number(r.mrp) > Number(r.price ?? 0) ? Number(r.mrp) : null,
    stockStatus: r.stock_status,
    stockQty: null,
    unit: null,
    imageUrl: r.image_url ?? null,
    url: r.slug ? `${base}/products/${encodeURIComponent(r.slug)}` : null,
    score,
  }
}

/** Active products for the send-product picker: price and stock from the catalog. */
export async function searchCatalog(q: string, limit = 10): Promise<CatalogMatch[]> {
  const text = q.trim().slice(0, 200)
  if (text.length < 2) return []
  const ids = await productIdsFor(text, Math.min(limit, 10))
  if (!ids.length) return []
  const [rows, base] = await Promise.all([
    queryMany<any>(`SELECT ${COLS} FROM products p WHERE p.id = ANY($1::uuid[]) AND p.is_active = TRUE`, [ids]),
    storeBaseUrlAsync().catch(() => ''),
  ])
  const order = new Map(ids.map((id, i) => [id, i]))
  return rows
    .sort((a, b) => (order.get(a.id) ?? 99) - (order.get(b.id) ?? 99))
    .map((r, i) => toMatch(r, base, Math.max(0.1, 1 - i * 0.08)))
}

/** One product (or one of its variants) as the catalog sells it right now; null when inactive or unknown. */
export async function loadMatch(productId: string, variantId?: string | null): Promise<CatalogMatch | null> {
  if (!/^[0-9a-f-]{36}$/i.test(productId)) return null
  const [row, base] = await Promise.all([
    queryOne<any>(`SELECT ${COLS} FROM products p WHERE p.id = $1 AND p.is_active = TRUE`, [productId]),
    storeBaseUrlAsync().catch(() => ''),
  ])
  if (!row) return null
  const m = toMatch(row, base, 1)
  if (!variantId) return m
  const v = await queryOne<any>(
    `SELECT sku, variant_name, price::float AS price, mrp::float AS mrp, unit, stock_status FROM product_variants WHERE id = $1 AND product_id = $2 AND is_active = TRUE`,
    [variantId, productId]
  )
  if (!v) return null
  const price = v.price != null ? Number(v.price) : m.price
  const { unit, chosen } = await boughtUnit({ productId, variantId })
  return {
    ...m,
    variantId,
    name: `${m.name} (${v.variant_name})`,
    sku: v.sku ?? m.sku,
    price,
    asked: unit && chosen ? { price: Math.round(sellingUnitPrice(price, unit.factor) * 100) / 100, pack: unit.display_label || unit.unit } : { price },
    mrp: v.mrp != null && Number(v.mrp) > price ? Number(v.mrp) : m.mrp,
    unit: v.unit ?? null,
    stockStatus: v.stock_status ?? m.stockStatus,
  }
}
