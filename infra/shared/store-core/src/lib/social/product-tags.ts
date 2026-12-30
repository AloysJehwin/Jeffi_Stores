import { META_GRAPH } from '@/lib/catalog/meta'
import { fetchWithRetry } from '@/lib/channels/ratelimit'
import { PLATFORM_TENANT_ID } from '@/lib/import/jobs'
import { getTenantSocialAccounts } from '@/lib/tenant-registry'
import { authFor } from './accounts'
import { clamp } from './product-tag-map'
import { SocialApiError, type SocialAuth } from './providers/types'

// Instagram product tagging (https://developers.facebook.com/docs/instagram-platform/instagram-api-with-facebook-login/product-tagging).
// The IG shop catalog is read through the Instagram endpoints, so no catalog_management call is made here.

export const TAG_SCOPE = 'instagram_shopping_tag_products'
export { MAX_FEED_TAGS, MAX_REEL_TAGS, MAX_SLIDE_TAGS, toIgTags, type StoredProductTag } from './product-tag-map'

async function graph(path: string, params: Record<string, string>, token: string, method: 'GET' | 'POST' | 'DELETE' = 'GET'): Promise<any> {
  const qs = new URLSearchParams({ ...params, access_token: token })
  const res = await fetchWithRetry(method === 'POST' ? `${META_GRAPH}/${path}` : `${META_GRAPH}/${path}?${qs}`, {
    method,
    ...(method === 'POST' ? { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: qs } : {}),
  })
  const json: any = await res.json().catch(() => ({}))
  if (!res.ok || json?.error) throw new SocialApiError('instagram', res.status, `Instagram: ${json?.error?.message ?? `HTTP ${res.status}`}`)
  return json
}

export interface TagStatus {
  connected: boolean
  eligible: boolean
  /** Why tagging is unavailable, shown in the picker. */
  reason: string | null
  catalogs: { id: string; name: string; shopName: string | null; productCount: number | null }[]
}

const off = (reason: string): TagStatus => ({ connected: false, eligible: false, reason, catalogs: [] })

/** Whether this store can tag products: Instagram connected, permission granted, shop approved, plus its catalogs. */
export async function tagStatus(tenantId: string | null): Promise<TagStatus> {
  const auth = await authFor(tenantId, 'instagram')
  if (!auth) return off('Connect Instagram in Accounts to tag products.')
  const rows = await getTenantSocialAccounts(tenantId ?? PLATFORM_TENANT_ID).catch(() => [])
  const granted = (rows.find(r => r.provider === 'instagram') ?? rows.find(r => r.provider === 'facebook'))?.granted_scopes
  if (granted && !granted.includes(TAG_SCOPE)) {
    return { ...off('Reconnect Facebook in Accounts and allow product tagging (instagram_shopping_tag_products).'), connected: true }
  }
  try {
    const e = await graph(auth.targetId, { fields: 'shopping_product_tag_eligibility' }, auth.accessToken)
    if (!e.shopping_product_tag_eligibility) {
      return { ...off('This Instagram account is not linked to an approved Instagram Shop yet, so Meta does not allow product tags.'), connected: true }
    }
    const c = await graph(`${auth.targetId}/available_catalogs`, {}, auth.accessToken)
    const catalogs = (c.data ?? []).map((x: any) => ({
      id: String(x.catalog_id),
      name: x.catalog_name ?? 'Catalog',
      shopName: x.shop_name ?? null,
      productCount: x.product_count == null ? null : Number(x.product_count),
    }))
    return { connected: true, eligible: true, reason: catalogs.length ? null : 'No Instagram shop catalog is available on this account.', catalogs }
  } catch (err: any) {
    return { ...off(String(err?.message ?? 'Could not check product tagging')), connected: true }
  }
}

export interface CatalogProduct {
  productId: string
  name: string
  imageUrl: string | null
  retailerId: string | null
  reviewStatus: string | null
}

/** Products in an IG shop catalog by name or SKU (all tag-eligible ones when q is empty). */
export async function searchCatalogProducts(auth: SocialAuth, catalogId: string, q: string, after?: string): Promise<{ products: CatalogProduct[]; next: string | null }> {
  const j = await graph(
    `${auth.targetId}/catalog_product_search`,
    { catalog_id: catalogId, ...(q ? { q } : {}), ...(after ? { after } : {}), limit: '25' },
    auth.accessToken
  )
  return {
    products: (j.data ?? []).map((p: any) => ({
      productId: String(p.product_id),
      name: p.product_name ?? '',
      imageUrl: p.image_url ?? null,
      retailerId: p.retailer_id ?? null,
      reviewStatus: p.review_status ?? null,
    })),
    next: j.paging?.cursors?.after && j.paging?.next ? String(j.paging.cursors.after) : null,
  }
}

/** Tags on a published media. */
export async function getMediaTags(auth: SocialAuth, mediaId: string) {
  const j = await graph(`${mediaId}/product_tags`, {}, auth.accessToken)
  return (j.data ?? []).map((t: any) => ({
    productId: String(t.product_id),
    name: t.name ?? null,
    imageUrl: t.image_url ?? null,
    price: t.price_string ?? null,
    reviewStatus: t.review_status ?? null,
    x: typeof t.x === 'number' ? t.x : null,
    y: typeof t.y === 'number' ? t.y : null,
  }))
}

/** Add tags or move existing ones (re-sending a product updates its x/y). */
export async function setMediaTags(auth: SocialAuth, mediaId: string, tags: { productId: string; x?: number; y?: number }[]): Promise<boolean> {
  const updated = tags.map(t => ({ product_id: t.productId, x: clamp(t.x), y: clamp(t.y) }))
  const j = await graph(`${mediaId}/product_tags`, { updated_tags: JSON.stringify(updated) }, auth.accessToken, 'POST')
  return j.success !== false
}

/** Remove tags from a published media. */
export async function deleteMediaTags(auth: SocialAuth, mediaId: string, productIds: string[]): Promise<boolean> {
  const j = await graph(`${mediaId}/product_tags`, { deleted_tags: JSON.stringify(productIds) }, auth.accessToken, 'DELETE')
  return j.success !== false
}
