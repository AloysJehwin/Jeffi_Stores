import { productLabel } from '@/lib/catalog/product-label'
import { queryMany } from '@/lib/shared/db'
import {
  buildProductSearchClause,
  buildProductSearchRank,
  buildVectorSearchClause,
  buildSearchClause,
} from '@/lib/catalog/search'
import { hasScope } from '@/lib/auth/scopes'
import { getTranslations } from 'next-intl/server'

export type SuggestItem = {
  id: string
  label: string
  sublabel?: string
  href?: string
}

export async function suggestLineItems(q: string): Promise<SuggestItem[]> {
  let idx = 1
  const params: unknown[] = []
  const sc = buildProductSearchClause(q, 'p.name', 'p.sku', 'p.search_vector', idx)
  params.push(...sc.params)
  idx = sc.nextIdx
  const sc2 = buildProductSearchClause(q, 'p.name', 'pv.sku', 'p.search_vector', idx)
  params.push(...sc2.params)
  idx = sc2.nextIdx
  const sc3 = buildProductSearchClause(q, 'p.name', 'ps.sku', 'p.search_vector', idx)
  params.push(...sc3.params)
  idx = sc3.nextIdx
  const svNameIdx = idx++
  params.push(`%${q}%`)
  const svVarIdx = idx++
  params.push(`%${q}%`)
  const searchWhereSv = `(${sc3.clause} OR ps.sub_variant_name ILIKE $${svNameIdx} OR pv.variant_name ILIKE $${svVarIdx})`
  const rk = buildProductSearchRank(q, 'name', 'search_vector', idx)
  params.push(...rk.params)
  idx = rk.nextIdx
  const limitIdx = idx
  params.push(10)

  const rows = await queryMany<{
    product_id: string
    variant_id: string | null
    sub_variant_id: string | null
    name: string
    variant_name: string | null
    sub_variant_name: string | null
    sku: string
    base_price: number | null
    mrp: number | null
    gst_percentage: number
    hsn_code: string | null
    inventory_quantity: number | null
    discount_pct: number | null
  }>(
    `SELECT product_id, variant_id, sub_variant_id, name, variant_name, sub_variant_name, sku, base_price, mrp, gst_percentage, hsn_code, inventory_quantity, discount_pct FROM (
       SELECT p.id AS product_id, NULL::uuid AS variant_id, NULL::uuid AS sub_variant_id,
              p.name, NULL AS variant_name, NULL AS sub_variant_name,
              p.sku, p.base_price, p.mrp, COALESCE(p.gst_percentage,0)::numeric AS gst_percentage, p.hsn_code,
              COALESCE(p.inventory_quantity,0)::numeric AS inventory_quantity,
              COALESCE(p.discount_pct,0)::numeric AS discount_pct,
              p.search_vector
       FROM products p
       WHERE p.is_active = true AND p.has_variants = false AND ${sc.clause}
       UNION ALL
       SELECT p.id AS product_id, pv.id AS variant_id, NULL::uuid AS sub_variant_id,
              p.name, pv.variant_name, NULL AS sub_variant_name,
              pv.sku, COALESCE(pv.price, p.base_price) AS base_price,
              COALESCE(pv.mrp, p.mrp) AS mrp,
              COALESCE(p.gst_percentage,0)::numeric AS gst_percentage, p.hsn_code,
              COALESCE(pv.inventory_quantity,0)::numeric AS inventory_quantity,
              COALESCE(pv.discount_pct, p.discount_pct, 0)::numeric AS discount_pct,
              p.search_vector
       FROM product_variants pv
       JOIN products p ON p.id = pv.product_id
       WHERE pv.is_active = true AND p.is_active = true AND ${sc2.clause}
         AND NOT EXISTS (SELECT 1 FROM product_sub_variants WHERE variant_id = pv.id AND is_active = true)
       UNION ALL
       SELECT p.id AS product_id, pv.id AS variant_id, ps.id AS sub_variant_id,
              p.name, pv.variant_name, ps.sub_variant_name,
              ps.sku, COALESCE(ps.price, 0) AS base_price,
              COALESCE(ps.mrp, pv.mrp, p.mrp) AS mrp,
              COALESCE(p.gst_percentage,0)::numeric AS gst_percentage, p.hsn_code,
              COALESCE(ps.inventory_quantity,0)::numeric AS inventory_quantity,
              COALESCE(ps.discount_pct, pv.discount_pct, p.discount_pct, 0)::numeric AS discount_pct,
              p.search_vector
       FROM product_sub_variants ps
       JOIN product_variants pv ON pv.id = ps.variant_id
       JOIN products p ON p.id = pv.product_id
       WHERE ps.is_active = true AND pv.is_active = true AND p.is_active = true AND ${searchWhereSv}
     ) r
     ORDER BY ${rk.rank}, name ASC, variant_name ASC NULLS FIRST
     LIMIT $${limitIdx}`,
    params
  )
  return (rows || []).map(r => {
    const displayName = productLabel(
      { product_name: r.name, variant_name: r.variant_name, sub_variant_name: r.sub_variant_name },
      ' — '
    )
    const encoded = [
      r.product_id,
      r.variant_id ?? '',
      r.base_price != null ? String(r.base_price) : '',
      String(r.gst_percentage),
      r.hsn_code ?? '',
      r.mrp != null ? String(r.mrp) : '',
      r.inventory_quantity != null ? String(r.inventory_quantity) : '',
      r.sub_variant_id ?? '',
      r.discount_pct != null ? String(r.discount_pct) : '0',
      r.variant_name ?? '',
      r.sub_variant_name ?? '',
    ].join('|')
    const priceStr = r.base_price != null ? ` · ₹${r.base_price}` : ''
    return { id: encoded, label: displayName, sublabel: `${r.sku}${priceStr}` }
  })
}

export async function suggestPoLineItems(q: string): Promise<SuggestItem[]> {
  let idx = 1
  const params: unknown[] = []
  const sc = buildProductSearchClause(q, 'p.name', 'p.sku', 'p.search_vector', idx)
  params.push(...sc.params)
  idx = sc.nextIdx
  const sc2 = buildProductSearchClause(q, 'p.name', 'pv.sku', 'p.search_vector', idx)
  params.push(...sc2.params)
  idx = sc2.nextIdx
  const sc3 = buildProductSearchClause(q, 'p.name', 'ps.sku', 'p.search_vector', idx)
  params.push(...sc3.params)
  idx = sc3.nextIdx
  const svNameIdx = idx++
  params.push(`%${q}%`)
  const svVarIdx = idx++
  params.push(`%${q}%`)
  const searchWhereSv = `(${sc3.clause} OR ps.sub_variant_name ILIKE $${svNameIdx} OR pv.variant_name ILIKE $${svVarIdx})`
  const rk = buildProductSearchRank(q, 'name', 'search_vector', idx)
  params.push(...rk.params)
  idx = rk.nextIdx
  const limitIdx = idx
  params.push(10)

  const rows = await queryMany<{
    product_id: string
    variant_id: string | null
    name: string
    variant_name: string | null
    sub_variant_name: string | null
    sku: string
    base_price: number | null
    mrp: number | null
    gst_percentage: number
    hsn_code: string | null
    sell_unit_label: string | null
    sell_unit_dimension: string | null
  }>(
    `SELECT product_id, variant_id, name, variant_name, sub_variant_name, sku, base_price, mrp, gst_percentage, hsn_code, sell_unit_label, sell_unit_dimension FROM (
       SELECT p.id AS product_id, NULL::uuid AS variant_id, p.name, NULL AS variant_name, NULL AS sub_variant_name,
              p.sku, p.base_price, p.mrp, COALESCE(p.gst_percentage,0)::numeric AS gst_percentage, p.hsn_code,
              p.search_vector,
              COALESCE(pu.display_label, pu.unit) AS sell_unit_label,
              pu.dimension AS sell_unit_dimension
       FROM products p
       LEFT JOIN product_units pu ON pu.id = p.sell_unit_id
       WHERE p.has_variants = false AND ${sc.clause}
       UNION ALL
       SELECT p.id AS product_id, pv.id AS variant_id, p.name, pv.variant_name, NULL AS sub_variant_name,
              pv.sku, COALESCE(pv.price, p.base_price) AS base_price,
              COALESCE(pv.mrp, p.mrp) AS mrp,
              COALESCE(p.gst_percentage,0)::numeric AS gst_percentage, p.hsn_code,
              p.search_vector,
              COALESCE(vpu.display_label, vpu.unit, ppu.display_label, ppu.unit) AS sell_unit_label,
              COALESCE(vpu.dimension, ppu.dimension) AS sell_unit_dimension
       FROM product_variants pv
       JOIN products p ON p.id = pv.product_id
       LEFT JOIN product_units vpu ON vpu.id = pv.sell_unit_id
       LEFT JOIN product_units ppu ON ppu.id = p.sell_unit_id
       WHERE ${sc2.clause}
         AND NOT EXISTS (SELECT 1 FROM product_sub_variants WHERE variant_id = pv.id AND is_active = true)
       UNION ALL
       SELECT p.id AS product_id, ps.id AS variant_id,
              p.name, pv.variant_name, ps.sub_variant_name,
              ps.sku, COALESCE(ps.price, 0) AS base_price,
              COALESCE(ps.mrp, pv.mrp, p.mrp) AS mrp,
              COALESCE(p.gst_percentage,0)::numeric AS gst_percentage, p.hsn_code,
              p.search_vector,
              COALESCE(vpu.display_label, vpu.unit, ppu.display_label, ppu.unit) AS sell_unit_label,
              COALESCE(vpu.dimension, ppu.dimension) AS sell_unit_dimension
       FROM product_sub_variants ps
       JOIN product_variants pv ON pv.id = ps.variant_id
       JOIN products p ON p.id = pv.product_id
       LEFT JOIN product_units vpu ON vpu.id = pv.sell_unit_id
       LEFT JOIN product_units ppu ON ppu.id = p.sell_unit_id
       WHERE ps.is_active = true AND pv.is_active = true AND p.is_active = true AND ${searchWhereSv}
     ) r
     ORDER BY ${rk.rank}, name ASC, variant_name ASC NULLS FIRST
     LIMIT $${limitIdx}`,
    params
  )
  return (rows || []).map(r => {
    const displayName = productLabel(
      { product_name: r.name, variant_name: r.variant_name, sub_variant_name: r.sub_variant_name },
      ' — '
    )
    const encoded = [
      r.product_id,
      r.variant_id ?? '',
      r.base_price != null ? String(r.base_price) : '',
      String(r.gst_percentage),
      r.hsn_code ?? '',
      r.mrp != null ? String(r.mrp) : '',
      r.sell_unit_label ?? '',
      r.sell_unit_dimension ?? '',
    ].join('|')
    const priceStr = r.base_price != null ? ` · ₹${r.base_price}` : ''
    return { id: encoded, label: displayName, sublabel: `${r.sku}${priceStr}` }
  })
}

export async function suggestProducts(q: string): Promise<SuggestItem[]> {
  const sc = buildProductSearchClause(q, 'p.name', 'p.sku', 'p.search_vector', 1)
  const rk = buildProductSearchRank(q, 'p.name', 'p.search_vector', sc.nextIdx)
  const rows = await queryMany<{ id: string; name: string; sku: string }>(
    `SELECT p.id, p.name, p.sku FROM products p
     WHERE p.is_active = true AND ${sc.clause}
     ORDER BY ${rk.rank}, p.name ASC LIMIT 6`,
    [...sc.params, ...rk.params]
  )
  return (rows || []).map(r => ({
    id: r.id,
    label: r.name,
    sublabel: r.sku,
    href: `/admin/products?search=${encodeURIComponent(r.name)}`,
  }))
}

export async function suggestOrders(q: string): Promise<SuggestItem[]> {
  const sc = buildVectorSearchClause(q, 'o.search_vector', ['o.customer_name'], ['o.order_number'], 1, 'simple')
  const rows = await queryMany<{ id: string; order_number: string; customer_name: string }>(
    `SELECT o.id, o.order_number, o.customer_name FROM orders o
     WHERE ${sc.clause} ORDER BY o.created_at DESC LIMIT 6`,
    sc.params
  )
  return (rows || []).map(r => ({
    id: r.id,
    label: r.order_number,
    sublabel: r.customer_name,
    href: `/admin/orders?search=${encodeURIComponent(r.order_number)}`,
  }))
}

// Whoever placed orders, guests included, most orders first; the id is the email the orders filter matches on.
export async function suggestOrderCustomers(q: string): Promise<SuggestItem[]> {
  const sc = buildSearchClause(q, ['o.customer_name', 'o.customer_email', 'o.customer_phone'], 1)
  const rows = await queryMany<{ email: string; name: string | null; phone: string | null; n: string }>(
    `SELECT lower(o.customer_email) AS email, max(o.customer_name) AS name, max(o.customer_phone) AS phone, count(*) AS n
       FROM orders o
      WHERE o.status IS DISTINCT FROM 'draft' AND o.customer_email IS NOT NULL AND ${sc.clause}
      GROUP BY lower(o.customer_email) ORDER BY count(*) DESC, max(o.created_at) DESC LIMIT 8`,
    sc.params
  )
  const t = await getTranslations('admin.core')
  return (rows || []).map(r => ({
    id: r.email,
    label: r.name || r.email,
    sublabel: [r.email, r.phone, t('suggest.orders', { count: Number(r.n) })].filter(Boolean).join(' · '),
  }))
}

export async function suggestCustomers(q: string): Promise<SuggestItem[]> {
  const sc = buildSearchClause(q, ['u.first_name', 'u.last_name', 'u.email', 'u.phone'], 1)
  const rows = await queryMany<{
    id: string
    first_name: string | null
    last_name: string | null
    email: string
    phone: string | null
  }>(
    `SELECT u.id, u.first_name, u.last_name, u.email, u.phone FROM users u
     LEFT JOIN customer_profiles cp ON cp.user_id = u.id
     WHERE u.is_guest = false AND ${sc.clause} ORDER BY u.first_name ASC, u.last_name ASC LIMIT 6`,
    sc.params
  )
  return (rows || []).map(r => {
    const name = [r.first_name, r.last_name].filter(Boolean).join(' ') || r.email
    return {
      id: r.id,
      label: name,
      sublabel: r.phone || r.email,
      href: `/admin/customers?search=${encodeURIComponent(r.email)}`,
    }
  })
}

export async function suggestInvoices(q: string): Promise<SuggestItem[]> {
  const sc = buildVectorSearchClause(
    q,
    'o.search_vector',
    ['o.customer_name'],
    ['o.invoice_number', 'o.order_number'],
    1,
    'simple'
  )
  const rows = await queryMany<{
    id: string
    invoice_number: string | null
    order_number: string
    customer_name: string
  }>(
    `SELECT o.id, o.invoice_number, o.order_number, o.customer_name FROM orders o
     WHERE o.invoice_number IS NOT NULL AND ${sc.clause}
     ORDER BY o.created_at DESC LIMIT 6`,
    sc.params
  )
  return (rows || []).map(r => ({ id: r.id, label: r.invoice_number || r.order_number, sublabel: r.customer_name }))
}

export async function suggestQuotations(q: string): Promise<SuggestItem[]> {
  const sc = buildVectorSearchClause(q, 'q.search_vector', ['q.consignee_name'], ['q.quote_number'], 1, 'simple')
  const rows = await queryMany<{ id: string; quote_number: string; consignee_name: string }>(
    `SELECT q.id, q.quote_number, q.consignee_name FROM quotations q
     WHERE ${sc.clause} ORDER BY q.created_at DESC LIMIT 6`,
    sc.params
  )
  return (rows || []).map(r => ({ id: r.id, label: r.quote_number, sublabel: r.consignee_name }))
}

export async function suggestCategories(q: string): Promise<SuggestItem[]> {
  const sc = buildSearchClause(q, ['name'], 1)
  const rows = await queryMany<{ id: string; name: string; slug: string }>(
    `SELECT id, name, slug FROM categories WHERE ${sc.clause} ORDER BY name ASC LIMIT 6`,
    sc.params
  )
  return (rows || []).map(r => ({ id: r.id, label: r.name, sublabel: r.slug }))
}

export async function suggestCoupons(q: string): Promise<SuggestItem[]> {
  const sc = buildSearchClause(q, ['code', 'description'], 1)
  const rows = await queryMany<{ id: string; code: string; discount_type: string; discount_value: string }>(
    `SELECT id, code, discount_type, discount_value FROM coupons WHERE ${sc.clause} ORDER BY code ASC LIMIT 6`,
    sc.params
  )
  const t = await getTranslations('admin.core')
  return (rows || []).map(r => ({
    id: r.id,
    label: r.code,
    sublabel: t('suggest.couponOff', { kind: r.discount_type === 'percentage' ? 'percentage' : 'amount', value: r.discount_value }),
  }))
}

export async function suggestBrands(q: string): Promise<SuggestItem[]> {
  const sc = buildSearchClause(q, ['name'], 1)
  const rows = await queryMany<{ id: string; name: string }>(
    `SELECT id, name FROM brands WHERE is_active = true AND ${sc.clause} ORDER BY name ASC LIMIT 6`,
    sc.params
  )
  return (rows || []).map(r => ({ id: r.id, label: r.name }))
}

export async function suggestSuppliers(q: string): Promise<SuggestItem[]> {
  const sc = buildSearchClause(q, ['name', 'gstin', 'contact_name'], 1)
  const rows = await queryMany<{ id: string; name: string; phone: string }>(
    `SELECT id, name, phone FROM suppliers WHERE is_active = true AND ${sc.clause} ORDER BY name ASC LIMIT 6`,
    sc.params
  )
  return (rows || []).map(r => ({ id: r.id, label: r.name, sublabel: r.phone }))
}

export async function suggestFinancialReceivables(q: string): Promise<SuggestItem[]> {
  const sc = buildVectorSearchClause(
    q,
    'o.search_vector',
    ['o.customer_name'],
    ['o.invoice_number', 'o.order_number'],
    1,
    'simple'
  )
  const rows = await queryMany<{ id: string; order_number: string; customer_name: string; total_amount: string }>(
    `SELECT o.id, o.order_number, o.customer_name, o.total_amount FROM orders o
     WHERE o.payment_status IN ('unpaid','partial') AND ${sc.clause}
     ORDER BY o.created_at DESC LIMIT 6`,
    sc.params
  )
  return (rows || []).map(r => ({
    id: r.id,
    label: r.customer_name,
    sublabel: `${r.order_number} · ₹${Number(r.total_amount).toLocaleString('en-IN')}`,
  }))
}

export async function suggestPurchaseOrders(q: string): Promise<SuggestItem[]> {
  const sc = buildSearchClause(q, ['po.po_number', 's.name'], 1)
  const rows = await queryMany<{ id: string; po_number: string; supplier_name: string; total_amount: string }>(
    `SELECT po.id, po.po_number, s.name AS supplier_name, po.total_amount
     FROM purchase_orders po JOIN suppliers s ON s.id = po.supplier_id
     WHERE po.status != 'cancelled' AND ${sc.clause}
     ORDER BY po.order_date DESC LIMIT 6`,
    sc.params
  )
  return (rows || []).map(r => ({
    id: r.id,
    label: r.po_number,
    sublabel: `${r.supplier_name} · ₹${Number(r.total_amount).toLocaleString('en-IN')}`,
  }))
}

export async function suggestReviewForms(q: string): Promise<SuggestItem[]> {
  const sc = buildSearchClause(q, ['title', 'slug'], 1)
  const rows = await queryMany<{ id: string; title: string; slug: string }>(
    `SELECT id, title, slug FROM review_forms WHERE ${sc.clause} ORDER BY title ASC LIMIT 6`,
    sc.params
  )
  return (rows || []).map(r => ({ id: r.id, label: r.title, sublabel: r.slug }))
}

export async function suggestLabelProducts(q: string): Promise<SuggestItem[]> {
  let idx = 1
  const params: unknown[] = []
  const sc = buildProductSearchClause(q, 'p.name', 'p.sku', 'p.search_vector', idx)
  params.push(...sc.params)
  idx = sc.nextIdx
  const sc2 = buildProductSearchClause(q, 'p.name', 'pv.sku', 'p.search_vector', idx)
  params.push(...sc2.params)
  idx = sc2.nextIdx
  const sc3 = buildProductSearchClause(q, 'p.name', 'ps.sku', 'p.search_vector', idx)
  params.push(...sc3.params)
  idx = sc3.nextIdx
  const svNameIdx = idx++
  params.push(`%${q}%`)
  const svVarIdx = idx++
  params.push(`%${q}%`)
  const searchWhereSv = `(${sc3.clause} OR ps.sub_variant_name ILIKE $${svNameIdx} OR pv.variant_name ILIKE $${svVarIdx})`
  const rk = buildProductSearchRank(q, 'name', 'search_vector', idx)
  params.push(...rk.params)
  idx = rk.nextIdx
  params.push(12)

  const rows = await queryMany<{
    id: string
    name: string
    variant_name: string | null
    sub_variant_name: string | null
    sku: string
    slug: string
    mrp: number | null
    price_ex_gst: number | null
    base_price: number | null
    gst_percentage: number
    brand_name: string | null
    gtin: string | null
    inventory_quantity: number | null
    product_id: string
    sell_unit_id: string | null
    parent_variant_id: string | null
  }>(
    `SELECT id, name, variant_name, sub_variant_name, sku, slug, mrp, price_ex_gst, base_price, gst_percentage, brand_name, gtin, inventory_quantity, product_id, sell_unit_id, parent_variant_id, search_vector FROM (
       SELECT 'product:' || p.id AS id, p.name, NULL AS variant_name, NULL AS sub_variant_name, p.sku, p.slug,
              COALESCE(p.mrp,0)::numeric AS mrp, p.price_ex_gst, p.base_price,
              COALESCE(p.gst_percentage,0)::numeric AS gst_percentage,
              b.name AS brand_name, p.gtin, COALESCE(p.inventory_quantity,0) AS inventory_quantity,
              p.id AS product_id, p.sell_unit_id, NULL::uuid AS parent_variant_id, p.search_vector
       FROM products p LEFT JOIN brands b ON b.id = p.brand_id
       WHERE p.is_active = true AND p.has_variants = false AND ${sc.clause}
       UNION ALL
       SELECT 'variant:' || pv.id AS id, p.name, pv.variant_name, NULL AS sub_variant_name, pv.sku, p.slug,
              COALESCE(pv.mrp,0)::numeric AS mrp, pv.price_ex_gst,
              COALESCE(pv.price, p.base_price) AS base_price,
              COALESCE(p.gst_percentage,0)::numeric AS gst_percentage,
              b.name AS brand_name, COALESCE(pv.gtin, p.gtin) AS gtin, COALESCE(pv.inventory_quantity,0) AS inventory_quantity,
              p.id AS product_id, COALESCE(pv.sell_unit_id, p.sell_unit_id) AS sell_unit_id, NULL::uuid AS parent_variant_id, p.search_vector
       FROM product_variants pv
       JOIN products p ON p.id = pv.product_id LEFT JOIN brands b ON b.id = p.brand_id
       WHERE pv.is_active = true AND p.is_active = true AND ${sc2.clause}
         AND NOT EXISTS (SELECT 1 FROM product_sub_variants WHERE variant_id = pv.id AND is_active = true)
       UNION ALL
       SELECT 'subvariant:' || ps.id AS id, p.name,
              pv.variant_name, ps.sub_variant_name,
              ps.sku, p.slug,
              COALESCE(ps.mrp,0)::numeric AS mrp, ps.price_ex_gst,
              COALESCE(ps.price,0) AS base_price,
              COALESCE(p.gst_percentage,0)::numeric AS gst_percentage,
              b.name AS brand_name, COALESCE(pv.gtin, p.gtin) AS gtin, COALESCE(ps.inventory_quantity,0) AS inventory_quantity,
              p.id AS product_id, COALESCE(pv.sell_unit_id, p.sell_unit_id) AS sell_unit_id, pv.id AS parent_variant_id, p.search_vector
       FROM product_sub_variants ps
       JOIN product_variants pv ON pv.id = ps.variant_id
       JOIN products p ON p.id = pv.product_id LEFT JOIN brands b ON b.id = p.brand_id
       WHERE ps.is_active = true AND pv.is_active = true AND p.is_active = true AND ${searchWhereSv}
     ) r
     ORDER BY ${rk.rank}, name ASC, variant_name ASC NULLS FIRST
     LIMIT $${idx}`,
    params
  )
  return (rows || []).map(r => {
    const displayName = productLabel(
      { product_name: r.name, variant_name: r.variant_name, sub_variant_name: r.sub_variant_name },
      ' — '
    )
    const encoded = [
      r.id,
      r.name,
      r.variant_name ?? '',
      r.sku,
      r.slug,
      r.mrp != null ? String(r.mrp) : '0',
      r.price_ex_gst != null ? String(r.price_ex_gst) : '',
      r.base_price != null ? String(r.base_price) : '0',
      String(r.gst_percentage),
      r.brand_name ?? '',
      r.gtin ?? '',
      r.inventory_quantity != null ? String(r.inventory_quantity) : '0',
      r.product_id ?? '',
      r.sell_unit_id ?? '',
      r.parent_variant_id ?? '',
    ].join('\x1f')
    return { id: encoded, label: displayName, sublabel: r.sku + (r.brand_name ? ` · ${r.brand_name}` : '') }
  })
}

export async function suggestScopedLabelProducts(q: string, flagCol: 'serialized' | 'perishable'): Promise<SuggestItem[]> {
  let idx = 1
  const params: unknown[] = []
  const sc = buildProductSearchClause(q, 'p.name', 'p.sku', 'p.search_vector', idx)
  params.push(...sc.params)
  idx = sc.nextIdx
  const sc2 = buildProductSearchClause(q, 'p.name', 'pv.sku', 'p.search_vector', idx)
  params.push(...sc2.params)
  idx = sc2.nextIdx
  const sc3 = buildProductSearchClause(q, 'p.name', 'ps.sku', 'p.search_vector', idx)
  params.push(...sc3.params)
  idx = sc3.nextIdx
  const svNameIdx = idx++
  params.push(`%${q}%`)
  const svVarIdx = idx++
  params.push(`%${q}%`)
  const searchWhereSv = `(${sc3.clause} OR ps.sub_variant_name ILIKE $${svNameIdx} OR pv.variant_name ILIKE $${svVarIdx})`
  const rk = buildProductSearchRank(q, 'name', 'search_vector', idx)
  params.push(...rk.params)
  idx = rk.nextIdx
  params.push(12)

  const flag = flagCol === 'serialized' ? 'p.serialized = true' : 'p.perishable = true'

  const rows = await queryMany<{
    id: string
    name: string
    variant_name: string | null
    sub_variant_name: string | null
    sku: string
    slug: string
    mrp: number | null
    price_ex_gst: number | null
    base_price: number | null
    gst_percentage: number
    brand_name: string | null
    gtin: string | null
    inventory_quantity: number | null
    product_id: string
    sell_unit_id: string | null
    parent_variant_id: string | null
  }>(
    `SELECT id, name, variant_name, sub_variant_name, sku, slug, mrp, price_ex_gst, base_price, gst_percentage, brand_name, gtin, inventory_quantity, product_id, sell_unit_id, parent_variant_id, search_vector FROM (
       SELECT 'product:' || p.id AS id, p.name, NULL AS variant_name, NULL AS sub_variant_name, p.sku, p.slug,
              COALESCE(p.mrp,0)::numeric AS mrp, p.price_ex_gst, p.base_price,
              COALESCE(p.gst_percentage,0)::numeric AS gst_percentage,
              b.name AS brand_name, p.gtin, COALESCE(p.inventory_quantity,0) AS inventory_quantity,
              p.id AS product_id, p.sell_unit_id, NULL::uuid AS parent_variant_id, p.search_vector
       FROM products p LEFT JOIN brands b ON b.id = p.brand_id
       WHERE p.is_active = true AND p.has_variants = false AND ${flag} AND ${sc.clause}
       UNION ALL
       SELECT 'variant:' || pv.id AS id, p.name, pv.variant_name, NULL AS sub_variant_name, pv.sku, p.slug,
              COALESCE(pv.mrp,0)::numeric AS mrp, pv.price_ex_gst,
              COALESCE(pv.price, p.base_price) AS base_price,
              COALESCE(p.gst_percentage,0)::numeric AS gst_percentage,
              b.name AS brand_name, COALESCE(pv.gtin, p.gtin) AS gtin, COALESCE(pv.inventory_quantity,0) AS inventory_quantity,
              p.id AS product_id, COALESCE(pv.sell_unit_id, p.sell_unit_id) AS sell_unit_id, NULL::uuid AS parent_variant_id, p.search_vector
       FROM product_variants pv
       JOIN products p ON p.id = pv.product_id LEFT JOIN brands b ON b.id = p.brand_id
       WHERE pv.is_active = true AND p.is_active = true AND ${flag} AND ${sc2.clause}
         AND NOT EXISTS (SELECT 1 FROM product_sub_variants WHERE variant_id = pv.id AND is_active = true)
       UNION ALL
       SELECT 'subvariant:' || ps.id AS id, p.name,
              pv.variant_name, ps.sub_variant_name,
              ps.sku, p.slug,
              COALESCE(ps.mrp,0)::numeric AS mrp, ps.price_ex_gst,
              COALESCE(ps.price,0) AS base_price,
              COALESCE(p.gst_percentage,0)::numeric AS gst_percentage,
              b.name AS brand_name, COALESCE(pv.gtin, p.gtin) AS gtin, COALESCE(ps.inventory_quantity,0) AS inventory_quantity,
              p.id AS product_id, COALESCE(pv.sell_unit_id, p.sell_unit_id) AS sell_unit_id, pv.id AS parent_variant_id, p.search_vector
       FROM product_sub_variants ps
       JOIN product_variants pv ON pv.id = ps.variant_id
       JOIN products p ON p.id = pv.product_id LEFT JOIN brands b ON b.id = p.brand_id
       WHERE ps.is_active = true AND pv.is_active = true AND p.is_active = true AND ${flag} AND ${searchWhereSv}
     ) r
     ORDER BY ${rk.rank}, name ASC, variant_name ASC NULLS FIRST
     LIMIT $${idx}`,
    params
  )
  return (rows || []).map(r => {
    const displayName = productLabel(
      { product_name: r.name, variant_name: r.variant_name, sub_variant_name: r.sub_variant_name },
      ' — '
    )
    const encoded = [
      r.id,
      r.name,
      r.variant_name ?? '',
      r.sku,
      r.slug,
      r.mrp != null ? String(r.mrp) : '0',
      r.price_ex_gst != null ? String(r.price_ex_gst) : '',
      r.base_price != null ? String(r.base_price) : '0',
      String(r.gst_percentage),
      r.brand_name ?? '',
      r.gtin ?? '',
      r.inventory_quantity != null ? String(r.inventory_quantity) : '0',
      r.product_id ?? '',
      r.sell_unit_id ?? '',
      r.parent_variant_id ?? '',
    ].join('\x1f')
    return { id: encoded, label: displayName, sublabel: r.sku + (r.brand_name ? ` · ${r.brand_name}` : '') }
  })
}

export async function suggestSerialProducts(q: string): Promise<SuggestItem[]> {
  return suggestScopedLabelProducts(q, 'serialized')
}

export async function suggestBatchProducts(q: string): Promise<SuggestItem[]> {
  return suggestScopedLabelProducts(q, 'perishable')
}

export async function suggestPayables(q: string): Promise<SuggestItem[]> {
  const sc = buildSearchClause(q, ['e.supplier_name', 'e.expense_number'], 1)
  const rows = await queryMany<{ id: string; supplier_name: string; expense_number: string; total_amount: string }>(
    `SELECT e.id, e.supplier_name, e.expense_number, e.total_amount FROM expenses e
     WHERE e.status != 'paid' AND ${sc.clause} ORDER BY e.expense_date DESC LIMIT 6`,
    sc.params
  )
  return (rows || []).map(r => ({
    id: r.id,
    label: r.supplier_name,
    sublabel: `${r.expense_number} · ₹${Number(r.total_amount).toLocaleString('en-IN')}`,
  }))
}

export const SUGGEST_HANDLERS: Record<string, (q: string) => Promise<SuggestItem[]>> = {
  line_items: suggestLineItems,
  po_line_items: suggestPoLineItems,
  admin_line_items: suggestPoLineItems,
  products: suggestProducts,
  orders: suggestOrders,
  customers: suggestCustomers,
  order_customers: suggestOrderCustomers,
  invoices: suggestInvoices,
  quotations: suggestQuotations,
  categories: suggestCategories,
  coupons: suggestCoupons,
  brands: suggestBrands,
  suppliers: suggestSuppliers,
  purchase_orders: suggestPurchaseOrders,
  receivables: suggestFinancialReceivables,
  payables: suggestPayables,
  review_forms: suggestReviewForms,
  label_products: suggestLabelProducts,
  serial_products: suggestSerialProducts,
  batch_products: suggestBatchProducts,
}

/** Any one of these scopes lets an admin use the type. */
export const SUGGEST_TYPE_SCOPES: Record<string, string[]> = {
  // quotations/invoices/cash sale/orders create (LineItemsSection), order ProductAdjustments
  line_items: ['quotations:read', 'invoices:read', 'orders:read', 'products:read'],
  // purchase-orders/new page
  po_line_items: ['inventory:read', 'products:read'],
  // same query pack as po_line_items; admin-side line pickers
  admin_line_items: ['inventory:read', 'products:read', 'orders:read'],
  // products list, social post composer, inventory
  products: ['products:read', 'inventory:read', 'social:read'],
  // orders list search
  orders: ['orders:read'],
  // customers list, coupon user selector
  customers: ['customers:read', 'coupons:read'],
  // orders list customer filter
  order_customers: ['orders:read', 'customers:read'],
  // invoices list, cash sale list search
  invoices: ['invoices:read'],
  // quotations list search
  quotations: ['quotations:read'],
  // categories list/overview
  categories: ['categories:read', 'products:read'],
  // coupons list search
  coupons: ['coupons:read'],
  // brands list, categories group overview
  brands: ['brands:read', 'categories:read', 'products:read'],
  // suppliers list/overview, purchase orders
  suppliers: ['inventory:read'],
  // purchase orders list search
  purchase_orders: ['inventory:read'],
  // no UI caller today; financial screens
  receivables: ['financial:read', 'invoices:read'],
  // no UI caller today; financial screens
  payables: ['financial:read', 'inventory:read'],
  // review forms list search
  review_forms: ['review_forms:read'],
  // labels page, shelving parts picker
  label_products: ['labels:read', 'products:read', 'shelving:read'],
  // labels page serial picker (BatchSerialLabelPicker)
  serial_products: ['labels:read', 'products:read'],
  // labels page batch picker (BatchSerialLabelPicker)
  batch_products: ['labels:read', 'products:read'],
}

export function canSuggest(role: string, scopes: string[], type: string): boolean {
  const allowed = SUGGEST_TYPE_SCOPES[type]
  if (!allowed) return false
  return allowed.some(s => hasScope(role, scopes, s))
}
