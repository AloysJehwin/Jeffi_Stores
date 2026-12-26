import { queryMany, queryOne } from '@/lib/shared/db'

// Shared product-join SQL used by both the Google Merchant (merchant/sync.ts) and the
// Amazon (amazon/sync.ts) feed builders, so the two never drift. Returns a product row
// with joined categories (self + parent + the whole chain), brand and its maker profile,
// ordered images, and active variants with their active sub-variants and own images
// (what the channel standard, lib/channel-standard/family.ts, reads).
const MEDIA = (where: string) => `COALESCE((SELECT jsonb_agg(jsonb_build_object('url', m.url, 'width', m.width, 'height', m.height)
  ORDER BY m.is_primary DESC, m.sort_order) FROM product_media m WHERE ${where} AND m.kind = 'image' AND m.status = 'ready'), '[]'::jsonb)`

const PRODUCT_SELECT = `
  SELECT p.*,
    json_build_object(
      'id', c.id, 'name', c.name, 'slug', c.slug,
      'google_product_category', c.google_product_category,
      'parent_name', pc.name,
      'parent_google_product_category', pc.google_product_category,
      'chain', (WITH RECURSIVE up AS (
                  SELECT k.id, k.name, k.parent_category_id, 0 AS depth FROM categories k WHERE k.id = p.category_id
                  UNION ALL
                  SELECT k.id, k.name, k.parent_category_id, up.depth + 1 FROM categories k JOIN up ON k.id = up.parent_category_id WHERE up.depth < 8)
                SELECT json_agg(json_build_object('id', up.id, 'name', up.name) ORDER BY up.depth) FROM up)
    ) AS categories,
    json_build_object(
      'id', b.id, 'name', b.name, 'manufacturer_name', b.manufacturer_name, 'manufacturer_address', b.manufacturer_address,
      'packer_name', b.packer_name, 'packer_address', b.packer_address, 'importer_name', b.importer_name,
      'importer_address', b.importer_address, 'country_of_origin', b.country_of_origin, 'consumer_care', b.consumer_care
    ) AS brands,
    COALESCE(
      (SELECT json_agg(pi ORDER BY pi.display_order)
       FROM product_images pi WHERE pi.product_id = p.id),
      '[]'::json
    ) AS product_images,
    COALESCE(
      (SELECT json_agg(to_jsonb(pv) || jsonb_build_object(
         'sub_variants', COALESCE((SELECT jsonb_agg(to_jsonb(sv) || jsonb_build_object('media', ${MEDIA('m.sub_variant_id = sv.id')}) ORDER BY sv.sub_variant_name)
                                    FROM product_sub_variants sv WHERE sv.variant_id = pv.id AND sv.is_active = true), '[]'::jsonb),
         'media', ${MEDIA('m.variant_id = pv.id AND m.sub_variant_id IS NULL')}
       ) ORDER BY pv.variant_name)
       FROM product_variants pv WHERE pv.product_id = p.id AND pv.is_active = true),
      '[]'::json
    ) AS product_variants,
    -- Product-level gallery from product_media (primary first); feeds prefer it over product_images.
    COALESCE(
      (SELECT json_agg(m.url ORDER BY m.is_primary DESC, m.sort_order)
       FROM product_media m
       WHERE m.root_product_id = p.id AND m.variant_id IS NULL AND m.sub_variant_id IS NULL
         AND m.kind = 'image' AND m.status = 'ready'),
      '[]'::json
    ) AS media_image_urls,
    ${MEDIA('m.root_product_id = p.id AND m.variant_id IS NULL AND m.sub_variant_id IS NULL')} AS media_images
  FROM products p
  LEFT JOIN categories c ON p.category_id = c.id
  LEFT JOIN categories pc ON c.parent_category_id = pc.id
  LEFT JOIN brands b ON p.brand_id = b.id
`

export async function fetchAllActiveProducts() {
  return queryMany(`${PRODUCT_SELECT} ORDER BY p.created_at DESC`)
}

/** Products for a push, limited to some brands and/or categories (a category includes its sub-categories), or to
 * exactly some products (none given: nothing, never the whole catalogue). */
export async function fetchProductsForPush(scope?: { brandIds?: string[]; categoryIds?: string[]; productIds?: string[] } | null) {
  if (scope?.productIds && !scope.productIds.length) return []
  const brandIds = scope?.brandIds?.length ? scope.brandIds : null
  const categoryIds = scope?.categoryIds?.length ? scope.categoryIds : null
  if (!brandIds && !categoryIds && !scope?.productIds) return fetchAllActiveProducts()
  return queryMany(
    `${PRODUCT_SELECT}
     WHERE ($1::uuid[] IS NULL OR p.brand_id = ANY($1::uuid[]))
       AND ($2::uuid[] IS NULL OR p.category_id IN (
         WITH RECURSIVE d AS (SELECT id FROM categories WHERE id = ANY($2::uuid[])
                              UNION SELECT k.id FROM categories k JOIN d ON k.parent_category_id = d.id)
         SELECT id FROM d))
       AND ($3::uuid[] IS NULL OR p.id = ANY($3::uuid[]))
     ORDER BY p.created_at DESC`,
    [brandIds, categoryIds, scope?.productIds ?? null]
  )
}

export async function fetchProduct(productId: string) {
  return queryOne(`${PRODUCT_SELECT} WHERE p.id = $1`, [productId])
}

export async function fetchProductsByIds(productIds: string[]) {
  if (!productIds.length) return []
  return queryMany(`${PRODUCT_SELECT} WHERE p.id = ANY($1::uuid[]) ORDER BY p.name`, [productIds])
}
