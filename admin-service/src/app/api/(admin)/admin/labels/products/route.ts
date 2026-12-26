import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryMany } from '@/lib/shared/db'
import { buildProductSearchClause, buildProductSearchRank } from '@/lib/catalog/search'
import { buildAttributeFilterClauses } from '@/lib/catalog/product-attribute-filters'
import { PRODUCTS_ENTITY, productQuickClauses } from '@/lib/filters/entities/products'
import { unitDefaultOrderSql, unitScopeSql } from '@jeffi/api-contracts/src/selling-units'

// Labels, and the product picker of the quotation, invoice, order and stock line items.
const PICKER_SCOPES = ['labels:read', 'products:read', 'quotations:read', 'invoices:read', 'orders:read', 'inventory:read']

// The default unit of a row's set in force (the most specific level with units).
const sellUnitJoin = (variant: string, subVariant: string) => `LEFT JOIN LATERAL (
           SELECT pu.unit, pu.display_label FROM product_units pu
            WHERE ${unitScopeSql('pu', 'p.id', variant, subVariant)}
            ORDER BY ${unitDefaultOrderSql('pu')} LIMIT 1) su ON TRUE`

export async function GET(request: NextRequest) {
  try {
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!PICKER_SCOPES.some(s => hasScope(admin.role, admin.scopes, s)))
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

    const { searchParams } = new URL(request.url)
    const q = searchParams.get('q')?.trim() || ''
    const productId = searchParams.get('product_id')?.trim() || ''
    const limit = Math.min(parseInt(searchParams.get('limit') || '40') || 40, 200)
    const offset = Math.min(Math.max(parseInt(searchParams.get('offset') || '0') || 0, 0), 10000)

    let idx = 1
    const params: unknown[] = []

    // The product list's filters (category takes its sub-categories along); active products only.
    const filters = PRODUCTS_ENTITY.custom?.normalize(searchParams) ?? {}
    delete filters.is_active
    const quick = productQuickClauses(filters, idx)
    params.push(...quick.params)
    idx = quick.nextIdx
    const attr = buildAttributeFilterClauses(filters, idx)
    params.push(...attr.params)
    idx = attr.nextIdx
    const filterConds = [...quick.conditions, ...attr.conditions]
    const catClause = filterConds.length ? filterConds.join(' AND ') : 'TRUE'

    const productClause = productId ? `p.id = $${idx++}::uuid` : 'TRUE'
    if (productId) params.push(productId)

    let searchWhere = 'TRUE'
    let searchWherePv = 'TRUE'
    let searchWhereSv = 'TRUE'
    let rank = '(0+0)'
    if (q) {
      const sc = buildProductSearchClause(q, 'p.name', 'p.sku', 'p.search_vector', idx)
      searchWhere = sc.clause
      params.push(...sc.params)
      idx = sc.nextIdx

      const sc2 = buildProductSearchClause(q, 'p.name', "concat_ws(' ', pv.sku, p.sku)", 'p.search_vector', idx)
      searchWherePv = sc2.clause
      params.push(...sc2.params)
      idx = sc2.nextIdx

      const sc3 = buildProductSearchClause(q, 'p.name', "concat_ws(' ', ps.sku, pv.sku, p.sku)", 'p.search_vector', idx)
      const svBaseClause = sc3.clause
      params.push(...sc3.params)
      idx = sc3.nextIdx
      const nameIdx = idx++
      params.push(`%${q.replace(/[\\%_]/g, c => `\\${c}`)}%`)
      searchWherePv = `(${searchWherePv} OR pv.variant_name ILIKE $${nameIdx})`
      searchWhereSv = `(${svBaseClause} OR ps.sub_variant_name ILIKE $${nameIdx} OR pv.variant_name ILIKE $${nameIdx})`

      const rk = buildProductSearchRank(q, 'name', 'search_vector', idx, 'sku')
      rank = rk.rank
      params.push(...rk.params)
      idx = rk.nextIdx
    }

    const limitIdx = idx++
    params.push(limit + 1)
    const offsetIdx = idx++
    params.push(offset)

    const rows = await queryMany(
      `SELECT * FROM (
         SELECT
           'product:' || p.id AS id,
           p.id AS product_id,
           NULL::uuid AS variant_id,
           p.name,
           NULL AS variant_name,
           p.sku,
           p.slug,
           COALESCE(p.mrp, 0)::numeric AS mrp,
           p.price_ex_gst,
           p.base_price,
           COALESCE(p.gst_percentage, 0)::numeric AS gst_percentage,
           p.hsn_code,
           b.name AS brand_name,
           p.gtin,
           COALESCE(p.inventory_quantity, 0)::numeric AS inventory_quantity,
           COALESCE(p.discount_pct, 0)::numeric AS discount_pct,
           COALESCE(su.display_label, su.unit) AS sell_unit_label,
           NULL::uuid AS sub_variant_id,
           p.serialized,
           p.fragile, p.hazardous, p.flammable, p.search_vector
         FROM products p
         LEFT JOIN brands b ON b.id = p.brand_id
         ${sellUnitJoin('NULL', 'NULL')}
         WHERE p.is_active = true AND p.has_variants = false AND ${catClause} AND ${productClause} AND ${searchWhere}

         UNION ALL

         SELECT
           'variant:' || pv.id AS id,
           p.id AS product_id,
           pv.id AS variant_id,
           p.name,
           pv.variant_name,
           pv.sku,
           p.slug,
           COALESCE(pv.mrp, 0)::numeric AS mrp,
           pv.price_ex_gst,
           COALESCE(pv.price, p.base_price) AS base_price,
           COALESCE(p.gst_percentage, 0)::numeric AS gst_percentage,
           p.hsn_code,
           b.name AS brand_name,
           COALESCE(pv.gtin, p.gtin) AS gtin,
           COALESCE(pv.inventory_quantity, 0)::numeric AS inventory_quantity,
           COALESCE(pv.discount_pct, p.discount_pct, 0)::numeric AS discount_pct,
           COALESCE(su.display_label, su.unit) AS sell_unit_label,
           NULL::uuid AS sub_variant_id,
           p.serialized,
           p.fragile, p.hazardous, p.flammable, p.search_vector
         FROM product_variants pv
         JOIN products p ON p.id = pv.product_id
         LEFT JOIN brands b ON b.id = p.brand_id
         ${sellUnitJoin('pv.id', 'NULL')}
         WHERE pv.is_active = true AND p.is_active = true AND ${catClause} AND ${productClause} AND ${searchWherePv}
           AND NOT EXISTS (SELECT 1 FROM product_sub_variants WHERE variant_id = pv.id AND is_active = true)

         UNION ALL

         SELECT
           'subvariant:' || ps.id AS id,
           p.id AS product_id,
           pv.id AS variant_id,
           p.name,
           ps.sub_variant_name || ' (' || pv.variant_name || ')' AS variant_name,
           ps.sku,
           p.slug,
           COALESCE(ps.mrp, 0)::numeric AS mrp,
           CASE WHEN ps.price IS NOT NULL THEN ps.price_ex_gst WHEN pv.price IS NOT NULL THEN pv.price_ex_gst ELSE p.price_ex_gst END AS price_ex_gst,
           COALESCE(ps.price, pv.price, p.base_price) AS base_price,
           COALESCE(p.gst_percentage, 0)::numeric AS gst_percentage,
           p.hsn_code,
           b.name AS brand_name,
           COALESCE(pv.gtin, p.gtin) AS gtin,
           COALESCE(ps.inventory_quantity, 0)::numeric AS inventory_quantity,
           COALESCE(ps.discount_pct, pv.discount_pct, p.discount_pct, 0)::numeric AS discount_pct,
           COALESCE(su.display_label, su.unit) AS sell_unit_label,
           ps.id AS sub_variant_id,
           p.serialized,
           p.fragile, p.hazardous, p.flammable, p.search_vector
         FROM product_sub_variants ps
         JOIN product_variants pv ON pv.id = ps.variant_id
         JOIN products p ON p.id = pv.product_id
         LEFT JOIN brands b ON b.id = p.brand_id
         ${sellUnitJoin('pv.id', 'ps.id')}
         WHERE ps.is_active = true AND pv.is_active = true AND p.is_active = true AND ${catClause} AND ${productClause} AND ${searchWhereSv}
       ) results
       ORDER BY ${rank}, name ASC, variant_name ASC NULLS FIRST, id
       LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
      params
    )

    const list = rows || []
    return NextResponse.json({
      products: list.slice(0, limit).map(({ search_vector: _sv, ...row }: any) => row),
      hasMore: list.length > limit,
    })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Failed' }, { status: 500 })
  }
}
