import { META_GRAPH } from '@/lib/catalog/meta'
import { feedPrior } from '@/lib/catalog/prior-price-shared'
import { linkSku } from '@/lib/catalog/sub-option-on-offer'
import { decryptToken } from '@/lib/crypto/token-cipher'
import { getTenantSocialAccounts } from '@/lib/tenant-registry'
import { authFor } from './accounts'
import { PLATFORM_TENANT_ID } from '@/lib/import/jobs'
import { query, queryMany, queryOne } from '@/lib/shared/db'
import { loadProductMediaMany, resolveImageUrls } from '@/lib/catalog/product-media'
import { loadBrandGate } from '@/lib/channels/brand-approvals'
import { listedPart, listedSql, loadProductGate } from '@/lib/channels/product-choice'
import { catalogBaseUrl } from '@/lib/shared/customer-links'
import { feedRows } from '@/lib/merchant/feed-rows'
import { clipTitle, listedPrices } from '@/lib/merchant/item-rules'
import { INDIA_FEED, feedAmount } from '@/lib/merchant/feed-target'
import { loadFeedTarget } from '@/lib/merchant/feed-plan'
import { resilientFetch } from '@jeffi/resilience'

// Meta product catalogs (catalog_management): list the catalogs the connected Facebook Page / business can
// manage, read one, and push store products through the Catalog Batch API. The chosen catalog is kept in the
// store's site_settings ('meta_catalog'), no schema of its own.
// Docs: https://developers.facebook.com/docs/marketing-api/catalog/reference
//       https://developers.facebook.com/docs/marketing-api/catalog-batch/

export const META_CATALOG_SETTING = 'meta_catalog'
export const CATALOG_SCOPE = 'catalog_management'
const BATCH_SIZE = 500

export class CatalogError extends Error {
  constructor(
    message: string,
    public status = 502,
    public code?: 'permission' | 'not_connected' | 'no_catalog'
  ) {
    super(message)
  }
}

export interface CatalogRef {
  id: string
  name: string
  productCount?: number
}
export interface CatalogItem {
  retailerId: string
  name: string | null
  price: string | null
  availability: string | null
  imageUrl: string | null
  url: string | null
}
export interface CatalogAccess {
  pageId: string
  token: string
  scopes: string[] | null
}

async function graph(path: string, token: string, opts: { params?: Record<string, string>; method?: 'GET' | 'POST'; body?: Record<string, string> } = {}): Promise<any> {
  const method = opts.method ?? 'GET'
  const qs = new URLSearchParams({ ...(opts.params ?? {}), access_token: token })
  const res = await resilientFetch('meta-graph:social',
    method === 'GET' ? `${META_GRAPH}/${path}?${qs}` : `${META_GRAPH}/${path}`,
    method === 'GET' ? { method } : { method, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ ...(opts.body ?? {}), access_token: token }) }
  )
  const json: any = await res.json().catch(() => ({}))
  if (!res.ok || json?.error) {
    const code = json?.error?.code
    const perm = code === 200 || code === 10 || code === 190 || (code >= 200 && code < 300)
    throw new CatalogError(`Meta: ${json?.error?.message ?? `HTTP ${res.status}`}`, perm ? 403 : 502, perm ? 'permission' : undefined)
  }
  return json
}

/** Facebook connection of the store: Page id, token and the permissions it was granted. Null when not connected. */
export async function catalogAccess(tenantId: string | null): Promise<CatalogAccess | null> {
  // The flagship's Social Posts connection is stored under the platform key.
  const rows = await getTenantSocialAccounts(tenantId ?? PLATFORM_TENANT_ID)
  const row = rows.find(r => r.provider === 'facebook')
  if (row?.page_id && row.access_token_enc) return { pageId: row.page_id, token: decryptToken(row.access_token_enc), scopes: row.granted_scopes ?? null }
  // No stored sign-in: the same Page token the rest of Social Posts posts with (the flagship's env Page), grants unknown.
  const auth = await authFor(tenantId, 'facebook').catch(() => null)
  return auth?.targetId && auth.accessToken ? { pageId: auth.targetId, token: auth.accessToken, scopes: null } : null
}

/** True when the connection is known to lack catalog_management (unknown grants are tried, not blocked). */
export const lacksCatalogScope = (a: CatalogAccess) => !!a.scopes && !a.scopes.includes(CATALOG_SCOPE)

/** GET /{page-id}?fields=business: the Business Manager that owns the Page, when the token may see it. */
async function businessIdOf(a: CatalogAccess): Promise<string | null> {
  try {
    const j = await graph(a.pageId, a.token, { params: { fields: 'business' } })
    return j?.business?.id ?? null
  } catch {
    return null
  }
}

const toRef = (c: any): CatalogRef => ({ id: String(c.id), name: c.name ?? String(c.id), productCount: c.product_count != null ? Number(c.product_count) : undefined })

/**
 * Catalogs the connection can manage: the business's owned and client catalogs, plus those assigned to the
 * Page itself (GET /{page-id}/product_catalogs).
 */
export async function listCatalogs(a: CatalogAccess): Promise<CatalogRef[]> {
  const fields = 'id,name,product_count'
  const out = new Map<string, CatalogRef>()
  const take = async (path: string, soft: boolean) => {
    try {
      const j = await graph(path, a.token, { params: { fields, limit: '50' } })
      for (const c of j.data ?? []) out.set(String(c.id), toRef(c))
    } catch (e) {
      if (!soft) throw e
    }
  }
  const business = await businessIdOf(a)
  if (business) {
    await take(`${business}/owned_product_catalogs`, true)
    await take(`${business}/client_product_catalogs`, true)
  }
  await take(`${a.pageId}/product_catalogs`, out.size > 0)
  return [...out.values()]
}

/** GET /{catalog-id}?fields=name,product_count */
export async function catalogSummary(catalogId: string, token: string): Promise<CatalogRef> {
  return toRef({ id: catalogId, ...(await graph(catalogId, token, { params: { fields: 'name,product_count' } })) })
}

/** GET /{catalog-id}/products */
export async function listCatalogItems(catalogId: string, token: string, limit = 50): Promise<CatalogItem[]> {
  const j = await graph(`${catalogId}/products`, token, { params: { fields: 'retailer_id,name,price,availability,image_url,url', limit: String(limit) } })
  return (j.data ?? []).map((p: any) => ({
    retailerId: String(p.retailer_id ?? p.id),
    name: p.name ?? null,
    price: p.price ?? null,
    availability: p.availability ?? null,
    imageUrl: p.image_url ?? null,
    url: p.url ?? null,
  }))
}

export interface BatchOutcome {
  sent: number
  handles: string[]
}

/** POST /{catalog-id}/items_batch, item_type=PRODUCT_ITEM, in chunks. UPDATE with allow_upsert creates missing items. */
export async function batchCatalog(
  catalogId: string,
  token: string,
  requests: Array<{ method: 'UPDATE' | 'DELETE'; data: Record<string, unknown> }>
): Promise<BatchOutcome> {
  const handles: string[] = []
  for (let i = 0; i < requests.length; i += BATCH_SIZE) {
    const chunk = requests.slice(i, i + BATCH_SIZE)
    const j = await graph(`${catalogId}/items_batch`, token, {
      method: 'POST',
      body: { item_type: 'PRODUCT_ITEM', allow_upsert: 'true', requests: JSON.stringify(chunk) },
    })
    for (const h of j?.handles ?? []) handles.push(String(h))
  }
  return { sent: requests.length, handles }
}

export const deleteCatalogItem = (catalogId: string, token: string, retailerId: string) =>
  batchCatalog(catalogId, token, [{ method: 'DELETE', data: { id: retailerId } }])

/** One catalog item (Batch API `data`) per product, or per active variant when the product has variants, priced in the
 *  store's currency. */
export function mapProductsToItems(
  products: any[],
  baseUrl: string,
  mediaByProduct: Map<string, any[]> = new Map(),
  currency: string = INDIA_FEED.currency
): Array<Record<string, unknown>> {
  const items: Array<Record<string, unknown>> = []
  for (const p of products) {
    const media = mediaByProduct.get(p.id) ?? []
    const primary = p.product_images?.find((i: any) => i.is_primary) ?? p.product_images?.[0]
    const image = resolveImageUrls(media)[0] || primary?.image_url || ''
    const description = String(p.description || p.ai_description || p.short_description || p.name || '').slice(0, 5000)
    const brand = p.brands?.name || undefined
    const active = p.is_active !== false
    const common = { description, condition: 'new', ...(brand ? { brand } : {}) }
    const price = (selling: number, mrp: number | null, prior?: number | null) => {
      const l = listedPrices(selling, mrp, prior)
      return { price: feedAmount(l.price, currency), ...(l.salePrice != null ? { sale_price: feedAmount(l.salePrice, currency) } : {}) }
    }
    const variants = p.has_variants ? (p.product_variants ?? []) : []
    if (variants.length) {
      for (const v of variants) {
        if (v.price == null || !v.sku) continue
        const own = resolveImageUrls(media, { variantId: v.id })[0] || image
        items.push({
          id: v.sku,
          item_group_id: p.sku,
          title: clipTitle(`${p.name} - ${v.variant_name}`),
          link: `${baseUrl}/products/${p.slug}?sku=${encodeURIComponent(linkSku(v))}`,
          image_link: own,
          availability: active && v.stock_status !== 'Out of Stock' ? 'in stock' : 'out of stock',
          ...price(Number(v.price), v.mrp ? Number(v.mrp) : p.mrp ? Number(p.mrp) : null, feedPrior(p, v.id)),
          ...common,
        })
      }
    } else if (p.sku && p.base_price != null) {
      items.push({
        id: p.sku,
        title: clipTitle(p.name || ''),
        link: `${baseUrl}/products/${p.slug}`,
        image_link: image,
        availability: active && p.stock_status !== 'Out of Stock' ? 'in stock' : 'out of stock',
        ...price(Number(p.base_price), p.mrp ? Number(p.mrp) : null, feedPrior(p)),
        ...common,
      })
    }
  }
  return items.filter(i => i.image_link)
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Store products (all active ones, or just `productIds`) as catalog items, honouring the Meta brand approvals and the
 *  store's choice of products; `off` are the SKUs it doesn't list on Meta. */
export async function loadCatalogItems(productIds?: string[]): Promise<{ items: Array<Record<string, unknown>>; off: string[] }> {
  const ids = [...new Set((productIds ?? []).filter(x => UUID.test(x)))]
  if (productIds && !ids.length) return { items: [], off: [] }
  const rows = await queryMany(
    `SELECT p.*,
       json_build_object('id', b.id, 'name', b.name) AS brands,
       COALESCE((SELECT json_agg(pi ORDER BY pi.display_order) FROM product_images pi WHERE pi.product_id = p.id), '[]'::json) AS product_images,
       COALESCE((SELECT json_agg(pv ORDER BY pv.variant_name) FROM product_variants pv WHERE pv.product_id = p.id AND pv.is_active = true), '[]'::json) AS product_variants
     FROM products p LEFT JOIN brands b ON p.brand_id = b.id
     WHERE p.is_draft = false AND p.is_digital = false AND ($1::boolean = false OR p.id = ANY($2::uuid[]))
       AND ($1::boolean = true OR p.is_active IS DISTINCT FROM false)
     ORDER BY p.created_at DESC`,
    [ids.length > 0, ids]
  )
  const [gate, choice] = await Promise.all([loadBrandGate('meta_ads'), loadProductGate('meta_ads')])
  const listed = rows.map((p: any) => listedPart(p, choice))
  const skus = (p: any): string[] => (p?.has_variants && p.product_variants?.length ? p.product_variants : [p]).map((x: any) => x?.sku).filter(Boolean)
  const off = rows.flatMap((p: any, i: number) => (listed[i] === p ? [] : skus(p).filter(s => !skus(listed[i]).includes(s))))
  const products = await feedRows(listed.filter((p: any) => p && gate.allows(p.brand_id)))
  const [baseUrl, media, target] = await Promise.all([catalogBaseUrl(), loadProductMediaMany(products.map((p: any) => p.id)), loadFeedTarget()])
  return { items: mapProductsToItems(products, baseUrl, media, target.currency), off }
}

export interface SavedCatalog {
  id: string
  name: string
}

export async function savedCatalog(): Promise<SavedCatalog | null> {
  const row = await queryOne<{ value: string | null }>(`SELECT value FROM site_settings WHERE key = $1`, [META_CATALOG_SETTING]).catch(() => null)
  try {
    const c = row?.value ? JSON.parse(row.value) : null
    return c?.id ? { id: String(c.id), name: String(c.name ?? c.id) } : null
  } catch {
    return null
  }
}

export async function saveCatalog(c: SavedCatalog): Promise<void> {
  await query(
    `INSERT INTO site_settings (key, value, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [META_CATALOG_SETTING, JSON.stringify({ id: c.id, name: c.name })]
  )
}

/** Pushes products to the catalog (create or update), and takes down the ones the store doesn't list on Meta. */
export async function syncProducts(catalogId: string, token: string, productIds?: string[]): Promise<BatchOutcome & { removed: number }> {
  const { items, off } = await loadCatalogItems(productIds)
  if (!items.length && !off.length) return { sent: 0, removed: 0, handles: [] }
  const { handles } = await batchCatalog(catalogId, token, [
    ...items.map(data => ({ method: 'UPDATE' as const, data })),
    ...off.map(id => ({ method: 'DELETE' as const, data: { id } })),
  ])
  return { sent: items.length, removed: off.length, handles }
}

/** Active store products for the picker. */
export async function listSyncableProducts(): Promise<Array<{ id: string; name: string; sku: string | null }>> {
  return queryMany(
    `SELECT p.id, p.name, p.sku FROM products p WHERE p.is_draft = false AND p.is_digital = false AND p.is_active IS DISTINCT FROM false
        AND ${listedSql('meta_ads')} ORDER BY p.created_at DESC LIMIT 300`
  )
}
