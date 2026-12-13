import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { queryMany, queryOne } from '@/lib/shared/db'
import { loadProductAddons, normaliseAddons } from '@/lib/catalog/product-addons'
import { adminApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

interface Params {
  params: Promise<{ id: string }>
}

// GET /api/admin/products/:id/addons[?draft=<id>] — the product's services and warranty plans (the draft's
// staged copy when it has one) and its sellable leaves for the per-variant matrix. Writes go through the
// draft (`_addons`), published with the product.
export async function GET(request: NextRequest, { params }: Params) {
  const admin = await requireAdminScope(request, 'products:read')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  const product = await queryOne<{ id: string; base_price: string | null; gst_percentage: string | null; hsn_code: string | null }>(
    `SELECT id, base_price, gst_percentage, hsn_code FROM products WHERE id = $1`,
    [id]
  )
  if (!product) return NextResponse.json({ error: await adminApi('productNotFound') }, { status: 404 })

  let addons = null
  let staged = false
  const draftId = request.nextUrl.searchParams.get('draft')
  if (draftId) {
    const d = await queryOne<{ addons: unknown }>(
      `SELECT fields->'_addons' AS addons FROM product_drafts WHERE id = $1 AND product_id = $2`,
      [draftId, id]
    )
    const raw = typeof d?.addons === 'string' ? safeJson(d.addons) : d?.addons
    if (Array.isArray(raw)) {
      try {
        addons = normaliseAddons(raw)
        staged = true
      } catch {
        addons = null
      }
    }
  }
  if (!addons) addons = await loadProductAddons(id)
  // Staged rows lack the product's GST that gst_from_product follows.
  const productGst = product.gst_percentage != null ? Number(product.gst_percentage) : null
  addons = addons.map(a => ({ ...a, product_gst_rate: productGst, product_hsn_code: product.hsn_code }))

  // Live, active leaves: a variant without active sub-variants, or each active sub-variant.
  const leaves = await queryMany(
    `SELECT v.id AS variant_id, v.variant_name, v.sku AS variant_sku, s.id AS sub_variant_id, s.sub_variant_name,
            COALESCE(s.sku, v.sku) AS sku, COALESCE(s.price, v.price)::float8 AS price
       FROM product_variants v
       LEFT JOIN product_sub_variants s ON s.variant_id = v.id AND s.is_active
      WHERE v.product_id = $1 AND v.is_active
      ORDER BY v.variant_name, s.sub_variant_name`,
    [id]
  )
  return NextResponse.json({
    addons,
    staged,
    leaves,
    base_price: product.base_price != null ? Number(product.base_price) : null,
    gst_rate: productGst,
    hsn_code: product.hsn_code,
  })
}

function safeJson(s: string): unknown {
  try {
    return JSON.parse(s)
  } catch {
    return null
  }
}
