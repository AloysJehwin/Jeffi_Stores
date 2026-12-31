import { DEFAULT_LOCALE, currencyDigits, currencySymbol, numberTagFor } from '@jeffi/i18n'
import { productLabel } from '@/lib/catalog/product-label'
import { poSuggestionId } from '@/lib/purchasing/prefill'
import { sellPriceSql } from '@/lib/purchasing/supplier-catalogue'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { queryMany } from '@/lib/shared/db'
import {
  buildProductSearchClause,
  buildProductSearchRank,
  buildVectorSearchClause,
  buildSearchClause,
  type SearchField,
} from '@/lib/catalog/search'
import { buildAttributeFilterClauses, type FilterParams } from '@/lib/catalog/product-attribute-filters'
import { sourceName } from '@/lib/enquiries/sources'
import { ENQUIRIES_ENTITY, ENQUIRY_PRODUCT } from '@/lib/filters/entities/enquiries'
import { productQuickClauses } from '@/lib/filters/entities/products'
import { hasScope } from '@/lib/auth/scopes'
import { cleanTrackingNumber } from '@/lib/shipping/manual-carriers'
import { getTranslations } from 'next-intl/server'
import { unitDefaultOrderSql, unitScopeSql } from '@jeffi/api-contracts/src/selling-units'

// The default unit of a row's set in force (the most specific level with units).
const sellUnitJoin = (variant: string, subVariant: string) => `LEFT JOIN LATERAL (
         SELECT u.unit, u.display_label, u.dimension FROM product_units u
          WHERE ${unitScopeSql('u', 'p.id', variant, subVariant)}
          ORDER BY ${unitDefaultOrderSql('u')} LIMIT 1) pu ON TRUE`
const sellUnitIdSql = (variant: string, subVariant: string) =>
  `(SELECT u.id FROM product_units u WHERE ${unitScopeSql('u', 'p.id', variant, subVariant)} ORDER BY ${unitDefaultOrderSql('u')} LIMIT 1)`

export type SuggestItem = {
  id: string
  label: string
  sublabel?: string
  href?: string
}

/** Paging for every handler; `field` and `filters` are read by the product line pickers. */
export type SuggestOpts = { limit: number; offset: number; field?: SearchField; filters?: FilterParams }
export const SUGGEST_PAGE = 20
const DEFAULT_OPTS: SuggestOpts = { limit: SUGGEST_PAGE, offset: 0 }
const page = (o: SuggestOpts) => `LIMIT ${Math.max(1, Math.trunc(o.limit))} OFFSET ${Math.max(0, Math.trunc(o.offset))}`
const escapeLike = (v: string) => v.replace(/[\\%_]/g, c => `\\${c}`)

/**
 * Search, filter and rank SQL for the product / variant / sub-variant union pickers. A variant also matches its
 * parent's SKU, so a product's own SKU finds all of its variants. Filters are the product list's (always active).
 */
function lineSearch(q: string, o: SuggestOpts) {
  const params: unknown[] = []
  let idx = 1
  const add = (c: { params: unknown[]; nextIdx: number }) => {
    params.push(...c.params)
    idx = c.nextIdx
  }
  const sc = buildProductSearchClause(q, 'p.name', 'p.sku', 'p.search_vector', idx, { field: o.field })
  add(sc)
  const sc2 = buildProductSearchClause(q, 'p.name', "concat_ws(' ', pv.sku, p.sku)", 'p.search_vector', idx, { field: o.field })
  add(sc2)
  const sc3 = buildProductSearchClause(q, 'p.name', "concat_ws(' ', ps.sku, pv.sku, p.sku)", 'p.search_vector', idx, { field: o.field })
  add(sc3)
  let variant = sc2.clause
  let sub = sc3.clause
  if (o.field !== 'sku' && q.trim()) {
    const n = `$${idx++}`
    params.push(`%${escapeLike(q.trim())}%`)
    variant = `(${variant} OR pv.variant_name ILIKE ${n})`
    sub = `(${sub} OR ps.sub_variant_name ILIKE ${n} OR pv.variant_name ILIKE ${n})`
  }
  let where = ''
  if (o.filters && Object.keys(o.filters).length) {
    const quick = productQuickClauses(o.filters as Record<string, string>, idx)
    add(quick)
    const attr = buildAttributeFilterClauses(o.filters, idx)
    add(attr)
    where = [...quick.conditions, ...attr.conditions].map(c => ` AND ${c}`).join('')
  }
  const rk = buildProductSearchRank(q, 'name', 'search_vector', idx, 'sku')
  add(rk)
  return { product: `${sc.clause}${where}`, variant: `${variant}${where}`, sub: `${sub}${where}`, rank: rk.rank, params }
}

/** The store's currency sign for picker sublabels (one ending in a letter gets a space), and an amount with it. The
 *  amount has the currency's decimals ("€940.20"); whole rupees go without, as in the admin's lists. */
async function storeMoney(): Promise<{ sign: string; isIndia: boolean; amount: (v: unknown) => string }> {
  const { currency, isIndia } = await getStoreRegion()
  const symbol = currencySymbol(currency)
  const sign = /\p{L}$/u.test(symbol) ? `${symbol} ` : symbol
  const tag = numberTagFor(currency, DEFAULT_LOCALE)
  const digits = currencyDigits(currency)
  const amount = (v: unknown) => {
    const n = Number(v)
    const least = isIndia && Number.isInteger(n) ? 0 : digits
    return sign + n.toLocaleString(tag, { minimumFractionDigits: least, maximumFractionDigits: digits })
  }
  return { sign, isIndia, amount }
}

export async function suggestLineItems(q: string, o: SuggestOpts = DEFAULT_OPTS): Promise<SuggestItem[]> {
  const ls = lineSearch(q, o)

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
    serialized: boolean | null
  }>(
    `SELECT product_id, variant_id, sub_variant_id, name, variant_name, sub_variant_name, sku, base_price, mrp, gst_percentage, hsn_code, inventory_quantity, discount_pct, serialized FROM (
       SELECT p.id AS product_id, NULL::uuid AS variant_id, NULL::uuid AS sub_variant_id,
              p.name, NULL AS variant_name, NULL AS sub_variant_name,
              p.sku, p.base_price, p.mrp, COALESCE(p.gst_percentage,0)::numeric AS gst_percentage, p.hsn_code,
              COALESCE(p.inventory_quantity,0)::numeric AS inventory_quantity,
              COALESCE(p.discount_pct,0)::numeric AS discount_pct,
              p.serialized, p.search_vector
       FROM products p
       WHERE p.is_active = true AND p.has_variants = false AND ${ls.product}
       UNION ALL
       SELECT p.id AS product_id, pv.id AS variant_id, NULL::uuid AS sub_variant_id,
              p.name, pv.variant_name, NULL AS sub_variant_name,
              pv.sku, COALESCE(pv.price, p.base_price) AS base_price,
              COALESCE(pv.mrp, p.mrp) AS mrp,
              COALESCE(p.gst_percentage,0)::numeric AS gst_percentage, p.hsn_code,
              COALESCE(pv.inventory_quantity,0)::numeric AS inventory_quantity,
              COALESCE(pv.discount_pct, p.discount_pct, 0)::numeric AS discount_pct,
              p.serialized, p.search_vector
       FROM product_variants pv
       JOIN products p ON p.id = pv.product_id
       WHERE pv.is_active = true AND p.is_active = true AND ${ls.variant}
         AND NOT EXISTS (SELECT 1 FROM product_sub_variants WHERE variant_id = pv.id AND is_active = true)
       UNION ALL
       SELECT p.id AS product_id, pv.id AS variant_id, ps.id AS sub_variant_id,
              p.name, pv.variant_name, ps.sub_variant_name,
              ps.sku, COALESCE(ps.price, 0) AS base_price,
              COALESCE(ps.mrp, pv.mrp, p.mrp) AS mrp,
              COALESCE(p.gst_percentage,0)::numeric AS gst_percentage, p.hsn_code,
              COALESCE(ps.inventory_quantity,0)::numeric AS inventory_quantity,
              COALESCE(ps.discount_pct, pv.discount_pct, p.discount_pct, 0)::numeric AS discount_pct,
              p.serialized, p.search_vector
       FROM product_sub_variants ps
       JOIN product_variants pv ON pv.id = ps.variant_id
       JOIN products p ON p.id = pv.product_id
       WHERE ps.is_active = true AND pv.is_active = true AND p.is_active = true AND ${ls.sub}
     ) r
     ORDER BY ${ls.rank}, name ASC, variant_name ASC NULLS FIRST
     ${page(o)}`,
    ls.params
  )
  const { sign } = await storeMoney()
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
      r.serialized ? '1' : '',
    ].join('|')
    const priceStr = r.base_price != null ? ` · ${sign}${r.base_price}` : ''
    return { id: encoded, label: displayName, sublabel: `${r.sku}${priceStr}` }
  })
}

export async function suggestPoLineItems(q: string, o: SuggestOpts = DEFAULT_OPTS): Promise<SuggestItem[]> {
  const ls = lineSearch(q, o)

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
    sell_unit_label: string | null
    sell_unit_dimension: string | null
    sell_price: number | null
  }>(
    `SELECT product_id, variant_id, sub_variant_id, name, variant_name, sub_variant_name, sku, base_price, mrp, gst_percentage, hsn_code, sell_unit_label, sell_unit_dimension, sell_price FROM (
       SELECT p.id AS product_id, NULL::uuid AS variant_id, NULL::uuid AS sub_variant_id, p.name, NULL AS variant_name, NULL AS sub_variant_name,
              p.sku, p.base_price, p.mrp, COALESCE(p.gst_percentage,0)::numeric AS gst_percentage, p.hsn_code,
              p.search_vector,
              COALESCE(pu.display_label, pu.unit) AS sell_unit_label,
              pu.dimension AS sell_unit_dimension, COALESCE(${sellPriceSql('p', 'base_price')}) AS sell_price
       FROM products p
       ${sellUnitJoin('NULL', 'NULL')}
       WHERE p.has_variants = false AND ${ls.product}
       UNION ALL
       SELECT p.id AS product_id, pv.id AS variant_id, NULL::uuid AS sub_variant_id, p.name, pv.variant_name, NULL AS sub_variant_name,
              pv.sku, COALESCE(pv.price, p.base_price) AS base_price,
              COALESCE(pv.mrp, p.mrp) AS mrp,
              COALESCE(p.gst_percentage,0)::numeric AS gst_percentage, p.hsn_code,
              p.search_vector,
              COALESCE(pu.display_label, pu.unit) AS sell_unit_label,
              pu.dimension AS sell_unit_dimension, COALESCE(${sellPriceSql('pv')}, ${sellPriceSql('p', 'base_price')}) AS sell_price
       FROM product_variants pv
       JOIN products p ON p.id = pv.product_id
       ${sellUnitJoin('pv.id', 'NULL')}
       WHERE ${ls.variant}
         AND NOT EXISTS (SELECT 1 FROM product_sub_variants WHERE variant_id = pv.id AND is_active = true)
       UNION ALL
       SELECT p.id AS product_id, pv.id AS variant_id, ps.id AS sub_variant_id,
              p.name, pv.variant_name, ps.sub_variant_name,
              ps.sku, COALESCE(ps.price, 0) AS base_price,
              COALESCE(ps.mrp, pv.mrp, p.mrp) AS mrp,
              COALESCE(p.gst_percentage,0)::numeric AS gst_percentage, p.hsn_code,
              p.search_vector,
              COALESCE(pu.display_label, pu.unit) AS sell_unit_label,
              pu.dimension AS sell_unit_dimension, COALESCE(${sellPriceSql('ps')}, ${sellPriceSql('pv')}, ${sellPriceSql('p', 'base_price')}) AS sell_price
       FROM product_sub_variants ps
       JOIN product_variants pv ON pv.id = ps.variant_id
       JOIN products p ON p.id = pv.product_id
       ${sellUnitJoin('pv.id', 'ps.id')}
       WHERE ps.is_active = true AND pv.is_active = true AND p.is_active = true AND ${ls.sub}
     ) r
     ORDER BY ${ls.rank}, name ASC, variant_name ASC NULLS FIRST
     ${page(o)}`,
    ls.params
  )
  const { sign } = await storeMoney()
  return (rows || []).map(r => {
    const displayName = productLabel(
      { product_name: r.name, variant_name: r.variant_name, sub_variant_name: r.sub_variant_name },
      ' — '
    )
    const priceStr = r.base_price != null ? ` · ${sign}${r.base_price}` : ''
    return { id: poSuggestionId(r), label: displayName, sublabel: `${r.sku}${priceStr}` }
  })
}

export async function suggestProducts(q: string, o: SuggestOpts = DEFAULT_OPTS): Promise<SuggestItem[]> {
  const sc = buildProductSearchClause(q, 'p.name', 'p.sku', 'p.search_vector', 1, { field: o.field, variantSkusOf: 'p.id' })
  const rk = buildProductSearchRank(q, 'p.name', 'p.search_vector', sc.nextIdx, 'p.sku')
  const rows = await queryMany<{ id: string; name: string; sku: string }>(
    `SELECT p.id, p.name, p.sku FROM products p
     WHERE p.is_active = true AND ${sc.clause}
     ORDER BY ${rk.rank}, p.name ASC ${page(o)}`,
    [...sc.params, ...rk.params]
  )
  return (rows || []).map(r => ({
    id: r.id,
    label: r.name,
    sublabel: r.sku,
    href: `/admin/products?search=${encodeURIComponent(r.name)}`,
  }))
}

// A parcel's number, whole or its beginning, from 6 characters: the order's own and those of its boxes. Typed with
// blanks between the digits it also matches the number saved without them. Null: what was typed is no such number.
function parcelClause(q: string, startIdx: number): { clause: string; params: string[] } | null {
  const typed = cleanTrackingNumber(q)
  const bare = typed.replace(/\s/g, '')
  if (bare.length < 6 || !/\d/.test(bare)) return null
  const params = [...new Set([typed, bare])].map(n => `${escapeLike(n)}%`)
  const startsLike = (col: string) => params.map((_, i) => `${col} ILIKE $${startIdx + i}`).join(' OR ')
  return {
    clause: `${startsLike('o.awb_number')} OR o.id = ANY(ARRAY(SELECT op.order_id FROM order_packages op WHERE ${startsLike('op.awb_number')}))`,
    params,
  }
}

export async function suggestOrders(q: string, o: SuggestOpts = DEFAULT_OPTS): Promise<SuggestItem[]> {
  const sc = buildVectorSearchClause(q, 'o.search_vector', ['o.customer_name'], ['o.order_number'], 1, 'simple')
  const parcel = parcelClause(q, sc.nextIdx)
  const rows = await queryMany<{ id: string; order_number: string; customer_name: string }>(
    `SELECT o.id, o.order_number, o.customer_name FROM orders o
     WHERE ${parcel ? `(${sc.clause} OR ${parcel.clause})` : sc.clause} ORDER BY o.created_at DESC ${page(o)}`,
    [...sc.params, ...(parcel?.params ?? [])]
  )
  return (rows || []).map(r => ({
    id: r.id,
    label: r.order_number,
    sublabel: r.customer_name,
    href: `/admin/orders?search=${encodeURIComponent(r.order_number)}`,
  }))
}

// Whoever placed orders, guests included, most orders first; the id is the email the orders filter matches on.
export async function suggestOrderCustomers(q: string, o: SuggestOpts = DEFAULT_OPTS): Promise<SuggestItem[]> {
  const sc = buildSearchClause(q, ['o.customer_name', 'o.customer_email', 'o.customer_phone'], 1)
  const rows = await queryMany<{ email: string; name: string | null; phone: string | null; n: string }>(
    `SELECT lower(o.customer_email) AS email, max(o.customer_name) AS name, max(o.customer_phone) AS phone, count(*) AS n
       FROM orders o
      WHERE o.status IS DISTINCT FROM 'draft' AND o.customer_email IS NOT NULL AND ${sc.clause}
      GROUP BY lower(o.customer_email) ORDER BY count(*) DESC, max(o.created_at) DESC ${page(o)}`,
    sc.params
  )
  const t = await getTranslations('admin.core')
  return (rows || []).map(r => ({
    id: r.email,
    label: r.name || r.email,
    sublabel: [r.email, r.phone, t('suggest.orders', { count: Number(r.n) })].filter(Boolean).join(' · '),
  }))
}

export async function suggestCustomers(q: string, o: SuggestOpts = DEFAULT_OPTS): Promise<SuggestItem[]> {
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
     WHERE u.is_guest = false AND ${sc.clause} ORDER BY u.first_name ASC, u.last_name ASC ${page(o)}`,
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

export async function suggestInvoices(q: string, o: SuggestOpts = DEFAULT_OPTS): Promise<SuggestItem[]> {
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
     ORDER BY o.created_at DESC ${page(o)}`,
    sc.params
  )
  return (rows || []).map(r => ({ id: r.id, label: r.invoice_number || r.order_number, sublabel: r.customer_name }))
}

// Counter sales, by receipt number, CS number or customer.
export async function suggestCashSales(q: string, o: SuggestOpts = DEFAULT_OPTS): Promise<SuggestItem[]> {
  const sc = buildVectorSearchClause(q, 'cs.search_vector', ['cs.customer_name'], ['cs.invoice_number', 'cs.sale_number'], 1, 'simple')
  const rows = await queryMany<{ id: string; invoice_number: string | null; sale_number: string; customer_name: string }>(
    `SELECT cs.id, cs.invoice_number, cs.sale_number, cs.customer_name FROM cash_sales cs
     WHERE ${sc.clause} ORDER BY cs.created_at DESC ${page(o)}`,
    sc.params
  )
  return (rows || []).map(r => ({ id: r.id, label: r.invoice_number || r.sale_number, sublabel: r.customer_name }))
}

export async function suggestBusinessRfqs(q: string, o: SuggestOpts = DEFAULT_OPTS): Promise<SuggestItem[]> {
  const rows = await queryMany<{ id: string; rfq_number: string; buyer: string | null }>(
    `SELECT r.id, r.rfq_number,
            COALESCE(NULLIF(bp.company_name, ''), NULLIF(btrim(concat_ws(' ', u.first_name, u.last_name)), ''), u.email) AS buyer
     FROM business_rfqs r JOIN users u ON u.id = r.user_id LEFT JOIN business_profiles bp ON bp.user_id = r.user_id
     WHERE r.rfq_number ILIKE $1 ORDER BY r.created_at DESC ${page(o)}`,
    [`%${escapeLike(q.trim())}%`]
  )
  return (rows || []).map(r => ({ id: r.id, label: r.rfq_number, sublabel: r.buyer || undefined }))
}

/** Enquiries of the outside sites by the buyer (name, company, mail, phone) or what he asked for. */
export async function suggestEnquiries(q: string, o: SuggestOpts = DEFAULT_OPTS): Promise<SuggestItem[]> {
  const sc = ENQUIRIES_ENTITY.search!.build(q, 1)
  const rows = await queryMany<{ id: string; source: string; what: string | null; buyer: string | null }>(
    `SELECT e.id, e.source, ${ENQUIRY_PRODUCT} AS what, COALESCE(e.buyer_company, e.buyer_name) AS buyer
     FROM channel_enquiries e WHERE ${sc.clause} ORDER BY e.received_at DESC ${page(o)}`,
    sc.params
  )
  return (rows || []).map(r => ({ id: r.id, label: r.what || sourceName(r.source), sublabel: [r.buyer, sourceName(r.source)].filter(Boolean).join(' · ') }))
}

export async function suggestQuotations(q: string, o: SuggestOpts = DEFAULT_OPTS): Promise<SuggestItem[]> {
  const sc = buildVectorSearchClause(q, 'q.search_vector', ['q.consignee_name'], ['q.quote_number'], 1, 'simple')
  const rows = await queryMany<{ id: string; quote_number: string; consignee_name: string }>(
    `SELECT q.id, q.quote_number, q.consignee_name FROM quotations q
     WHERE ${sc.clause} ORDER BY q.created_at DESC ${page(o)}`,
    sc.params
  )
  return (rows || []).map(r => ({ id: r.id, label: r.quote_number, sublabel: r.consignee_name }))
}

export async function suggestCategories(q: string, o: SuggestOpts = DEFAULT_OPTS): Promise<SuggestItem[]> {
  const sc = buildSearchClause(q, ['name'], 1)
  const rows = await queryMany<{ id: string; name: string; slug: string }>(
    `SELECT id, name, slug FROM categories WHERE ${sc.clause} ORDER BY name ASC ${page(o)}`,
    sc.params
  )
  return (rows || []).map(r => ({ id: r.id, label: r.name, sublabel: r.slug }))
}

export async function suggestCoupons(q: string, o: SuggestOpts = DEFAULT_OPTS): Promise<SuggestItem[]> {
  const sc = buildSearchClause(q, ['code', 'description'], 1)
  const rows = await queryMany<{ id: string; code: string; discount_type: string; discount_value: string }>(
    `SELECT id, code, discount_type, discount_value FROM coupons WHERE ${sc.clause} ORDER BY code ASC ${page(o)}`,
    sc.params
  )
  const t = await getTranslations('admin.core')
  const { sign, isIndia } = await storeMoney()
  // An Indian store keeps the message every language already has; abroad the amount carries the store's sign.
  return (rows || []).map(r => ({
    id: r.id,
    label: r.code,
    sublabel:
      r.discount_type === 'percentage' || isIndia
        ? t('suggest.couponOff', { kind: r.discount_type === 'percentage' ? 'percentage' : 'amount', value: r.discount_value })
        : t('suggest.couponAmountOff', { amount: `${sign}${r.discount_value}` }),
  }))
}

export async function suggestBrands(q: string, o: SuggestOpts = DEFAULT_OPTS): Promise<SuggestItem[]> {
  const sc = buildSearchClause(q, ['name'], 1)
  const rows = await queryMany<{ id: string; name: string }>(
    `SELECT id, name FROM brands WHERE is_active = true AND ${sc.clause} ORDER BY name ASC ${page(o)}`,
    sc.params
  )
  return (rows || []).map(r => ({ id: r.id, label: r.name }))
}

export async function suggestSuppliers(q: string, o: SuggestOpts = DEFAULT_OPTS): Promise<SuggestItem[]> {
  const sc = buildSearchClause(q, ['name', 'gstin', 'contact_name'], 1)
  const rows = await queryMany<{ id: string; name: string; phone: string }>(
    `SELECT id, name, phone FROM suppliers WHERE is_active = true AND ${sc.clause} ORDER BY name ASC ${page(o)}`,
    sc.params
  )
  return (rows || []).map(r => ({ id: r.id, label: r.name, sublabel: r.phone }))
}

export async function suggestFinancialReceivables(q: string, o: SuggestOpts = DEFAULT_OPTS): Promise<SuggestItem[]> {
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
     ORDER BY o.created_at DESC ${page(o)}`,
    sc.params
  )
  const { amount } = await storeMoney()
  return (rows || []).map(r => ({
    id: r.id,
    label: r.customer_name,
    sublabel: `${r.order_number} · ${amount(r.total_amount)}`,
  }))
}

export async function suggestPurchaseOrders(q: string, o: SuggestOpts = DEFAULT_OPTS): Promise<SuggestItem[]> {
  const sc = buildSearchClause(q, ['po.po_number', 's.name'], 1)
  const rows = await queryMany<{ id: string; po_number: string; supplier_name: string; total_amount: string }>(
    `SELECT po.id, po.po_number, s.name AS supplier_name, po.total_amount
     FROM purchase_orders po JOIN suppliers s ON s.id = po.supplier_id
     WHERE po.status != 'cancelled' AND ${sc.clause}
     ORDER BY po.order_date DESC ${page(o)}`,
    sc.params
  )
  const { amount } = await storeMoney()
  return (rows || []).map(r => ({
    id: r.id,
    label: r.po_number,
    sublabel: `${r.supplier_name} · ${amount(r.total_amount)}`,
  }))
}

export async function suggestReviewForms(q: string, o: SuggestOpts = DEFAULT_OPTS): Promise<SuggestItem[]> {
  const sc = buildSearchClause(q, ['title', 'slug'], 1)
  const rows = await queryMany<{ id: string; title: string; slug: string }>(
    `SELECT id, title, slug FROM review_forms WHERE ${sc.clause} ORDER BY title ASC ${page(o)}`,
    sc.params
  )
  return (rows || []).map(r => ({ id: r.id, label: r.title, sublabel: r.slug }))
}

export async function suggestLabelProducts(q: string, o: SuggestOpts = DEFAULT_OPTS): Promise<SuggestItem[]> {
  const ls = lineSearch(q, o)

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
              p.id AS product_id, ${sellUnitIdSql('NULL', 'NULL')} AS sell_unit_id, NULL::uuid AS parent_variant_id, p.search_vector
       FROM products p LEFT JOIN brands b ON b.id = p.brand_id
       WHERE p.is_active = true AND p.has_variants = false AND ${ls.product}
       UNION ALL
       SELECT 'variant:' || pv.id AS id, p.name, pv.variant_name, NULL AS sub_variant_name, pv.sku, p.slug,
              COALESCE(pv.mrp,0)::numeric AS mrp, pv.price_ex_gst,
              COALESCE(pv.price, p.base_price) AS base_price,
              COALESCE(p.gst_percentage,0)::numeric AS gst_percentage,
              b.name AS brand_name, COALESCE(pv.gtin, p.gtin) AS gtin, COALESCE(pv.inventory_quantity,0) AS inventory_quantity,
              p.id AS product_id, ${sellUnitIdSql('pv.id', 'NULL')} AS sell_unit_id, NULL::uuid AS parent_variant_id, p.search_vector
       FROM product_variants pv
       JOIN products p ON p.id = pv.product_id LEFT JOIN brands b ON b.id = p.brand_id
       WHERE pv.is_active = true AND p.is_active = true AND ${ls.variant}
         AND NOT EXISTS (SELECT 1 FROM product_sub_variants WHERE variant_id = pv.id AND is_active = true)
       UNION ALL
       SELECT 'subvariant:' || ps.id AS id, p.name,
              pv.variant_name, ps.sub_variant_name,
              ps.sku, p.slug,
              COALESCE(ps.mrp,0)::numeric AS mrp, ps.price_ex_gst,
              COALESCE(ps.price,0) AS base_price,
              COALESCE(p.gst_percentage,0)::numeric AS gst_percentage,
              b.name AS brand_name, COALESCE(pv.gtin, p.gtin) AS gtin, COALESCE(ps.inventory_quantity,0) AS inventory_quantity,
              p.id AS product_id, ${sellUnitIdSql('pv.id', 'ps.id')} AS sell_unit_id, pv.id AS parent_variant_id, p.search_vector
       FROM product_sub_variants ps
       JOIN product_variants pv ON pv.id = ps.variant_id
       JOIN products p ON p.id = pv.product_id LEFT JOIN brands b ON b.id = p.brand_id
       WHERE ps.is_active = true AND pv.is_active = true AND p.is_active = true AND ${ls.sub}
     ) r
     ORDER BY ${ls.rank}, name ASC, variant_name ASC NULLS FIRST
     ${page(o)}`,
    ls.params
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

export async function suggestScopedLabelProducts(q: string, o: SuggestOpts, flagCol: 'serialized' | 'perishable'): Promise<SuggestItem[]> {
  const ls = lineSearch(q, o)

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
              p.id AS product_id, ${sellUnitIdSql('NULL', 'NULL')} AS sell_unit_id, NULL::uuid AS parent_variant_id, p.search_vector
       FROM products p LEFT JOIN brands b ON b.id = p.brand_id
       WHERE p.is_active = true AND p.has_variants = false AND ${flag} AND ${ls.product}
       UNION ALL
       SELECT 'variant:' || pv.id AS id, p.name, pv.variant_name, NULL AS sub_variant_name, pv.sku, p.slug,
              COALESCE(pv.mrp,0)::numeric AS mrp, pv.price_ex_gst,
              COALESCE(pv.price, p.base_price) AS base_price,
              COALESCE(p.gst_percentage,0)::numeric AS gst_percentage,
              b.name AS brand_name, COALESCE(pv.gtin, p.gtin) AS gtin, COALESCE(pv.inventory_quantity,0) AS inventory_quantity,
              p.id AS product_id, ${sellUnitIdSql('pv.id', 'NULL')} AS sell_unit_id, NULL::uuid AS parent_variant_id, p.search_vector
       FROM product_variants pv
       JOIN products p ON p.id = pv.product_id LEFT JOIN brands b ON b.id = p.brand_id
       WHERE pv.is_active = true AND p.is_active = true AND ${flag} AND ${ls.variant}
         AND NOT EXISTS (SELECT 1 FROM product_sub_variants WHERE variant_id = pv.id AND is_active = true)
       UNION ALL
       SELECT 'subvariant:' || ps.id AS id, p.name,
              pv.variant_name, ps.sub_variant_name,
              ps.sku, p.slug,
              COALESCE(ps.mrp,0)::numeric AS mrp, ps.price_ex_gst,
              COALESCE(ps.price,0) AS base_price,
              COALESCE(p.gst_percentage,0)::numeric AS gst_percentage,
              b.name AS brand_name, COALESCE(pv.gtin, p.gtin) AS gtin, COALESCE(ps.inventory_quantity,0) AS inventory_quantity,
              p.id AS product_id, ${sellUnitIdSql('pv.id', 'ps.id')} AS sell_unit_id, pv.id AS parent_variant_id, p.search_vector
       FROM product_sub_variants ps
       JOIN product_variants pv ON pv.id = ps.variant_id
       JOIN products p ON p.id = pv.product_id LEFT JOIN brands b ON b.id = p.brand_id
       WHERE ps.is_active = true AND pv.is_active = true AND p.is_active = true AND ${flag} AND ${ls.sub}
     ) r
     ORDER BY ${ls.rank}, name ASC, variant_name ASC NULLS FIRST
     ${page(o)}`,
    ls.params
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

export async function suggestSerialProducts(q: string, o: SuggestOpts = DEFAULT_OPTS): Promise<SuggestItem[]> {
  return suggestScopedLabelProducts(q, o, 'serialized')
}

export async function suggestBatchProducts(q: string, o: SuggestOpts = DEFAULT_OPTS): Promise<SuggestItem[]> {
  return suggestScopedLabelProducts(q, o, 'perishable')
}

export async function suggestPayables(q: string, o: SuggestOpts = DEFAULT_OPTS): Promise<SuggestItem[]> {
  const sc = buildSearchClause(q, ['e.supplier_name', 'e.expense_number'], 1)
  const rows = await queryMany<{ id: string; supplier_name: string; expense_number: string; total_amount: string }>(
    `SELECT e.id, e.supplier_name, e.expense_number, e.total_amount FROM expenses e
     WHERE e.status != 'paid' AND ${sc.clause} ORDER BY e.expense_date DESC ${page(o)}`,
    sc.params
  )
  const { amount } = await storeMoney()
  return (rows || []).map(r => ({
    id: r.id,
    label: r.supplier_name,
    sublabel: `${r.expense_number} · ${amount(r.total_amount)}`,
  }))
}

export const SUGGEST_HANDLERS: Record<string, (q: string, o: SuggestOpts) => Promise<SuggestItem[]>> = {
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
