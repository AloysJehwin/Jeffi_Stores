import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { query, queryMany } from '@/lib/shared/db'
import { allFilterValues, splitFilterValues } from '@jeffi/list-filters/client'
import { buildAttributeFilterClauses } from '@/lib/catalog/product-attribute-filters'
import { buildProductSearchClause } from '@/lib/catalog/search'
import { filterLimitAnswer } from '@/lib/filters/limit-answer'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { afterResponse } from '@/lib/shared/after-response'
import { INDIA_ONLY_OPS } from '@admin/app/(admin)/admin/controls/_components/operations'
import { taxonomyOp } from '@admin/app/(admin)/admin/controls/_components/taxonomy-operations'
import { controlsOwner } from './access'
import { OpValueError } from './bulk-ops'
import { checkProductOp } from './product-ops'
import { checkTaxonomyOp } from './taxonomy-ops'
import { readImageForm, stageImage } from './image-op'
import { ControlsBusyError, jobBusy, runTick, startJob, type Target } from './jobs'

// Controls: bulk changes to products, categories and brands, the store owner's alone. A change starts a job
// (jobs.ts) and answers at once; History follows it.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
// The first stretch runs right after the answer; the controls-jobs cron carries on with what is left.
const AFTER_BUDGET_MS = 4 * 60_000
const poolDb = { query: (sql: string, params?: any[]) => query(sql, params) }

// ── filter query builder ──────────────────────────────────────────────────────

const STOCK: Record<string, string> = { low: 'Low Stock', out: 'Out of Stock' }

function buildFilterQuery(filters: Record<string, string>) {
  const conditions: string[] = ['p.is_draft = false']
  if (filters.is_active === 'false') conditions.push('p.is_active = false')
  else if (filters.is_active !== 'any') conditions.push('p.is_active = true')
  const params: unknown[] = []

  // Several choices of one filter come pipe-joined. A choice nobody knows matches nothing; it never drops the filter.
  function pick(name: string, raw: string | undefined, known: (v: string) => string | undefined): string | null {
    if (!raw) return null
    params.push(allFilterValues(name, splitFilterValues(raw, { commas: true })).flatMap(v => known(v) ?? []))
    return `$${params.length}`
  }
  const id = (v: string) => (UUID.test(v) ? v : undefined)

  const stock = pick('stock', filters.stock, v => STOCK[v])
  if (stock) conditions.push(`p.stock_status = ANY(${stock}::text[])`)
  const cats = pick('category_id', filters.category_id, id)
  if (cats) conditions.push(`p.category_id IN (SELECT id FROM categories WHERE id = ANY(${cats}::uuid[]) OR parent_category_id = ANY(${cats}::uuid[]))`)
  const brands = pick('brand_id', filters.brand_id, id)
  if (brands) conditions.push(`p.brand_id = ANY(${brands}::uuid[])`)
  const attr = buildAttributeFilterClauses(filters, params.length + 1)
  conditions.push(...attr.conditions)
  params.push(...attr.params)
  if (filters.search) {
    const sc = buildProductSearchClause(filters.search, 'p.name', 'p.sku', 'p.search_vector', params.length + 1)
    conditions.push(sc.clause)
    params.push(...sc.params)
  }
  if (filters.product_ids) {
    const ids = filters.product_ids.split(',').filter(Boolean)
    if (ids.length) {
      params.push(ids)
      conditions.push(`p.id = ANY($${params.length}::uuid[])`)
    }
  }

  const where = conditions.join(' AND ')
  const sql = `
    SELECT p.id, p.name, p.has_variants, p.sku,
           p.mrp_ex_gst, p.mrp, p.price_ex_gst, p.base_price,
           p.discount_pct, p.gst_percentage,
           p.grade, p.condition, p.target_gender, p.shipping_class,
           p.tax_class, p.hsn_code, p.handling_days, p.warranty_months,
           p.is_featured, p.is_searchable, p.is_active,
           b.name AS brand_name, c.name AS category_name,
           (SELECT MIN(pv.mrp_ex_gst) FROM product_variants pv WHERE pv.product_id = p.id AND pv.is_active = true) AS variant_mrp_min,
           (SELECT MAX(pv.mrp_ex_gst) FROM product_variants pv WHERE pv.product_id = p.id AND pv.is_active = true) AS variant_mrp_max
    FROM products p
    LEFT JOIN brands b ON b.id = p.brand_id
    LEFT JOIN categories c ON c.id = p.category_id
    WHERE ${where}
    ORDER BY p.name`

  return { sql, params }
}

// ── GET — products matching the filters, or the categories / brands to choose from ─────────────────────────────

async function listTaxonomy(target: 'categories' | 'brands', sp: Record<string, string>) {
  const where = [`NOT t.is_draft`]
  const params: unknown[] = []
  if (sp.is_active === 'true' || sp.is_active === 'false') {
    params.push(sp.is_active === 'true')
    where.push(`t.is_active = $${params.length}`)
  }
  if (sp.search?.trim()) {
    params.push(`%${sp.search.trim().replace(/[\\%_]/g, '\\$&')}%`)
    where.push(`t.name ILIKE $${params.length}`)
  }
  const column = target === 'categories' ? 'category_id' : 'brand_id'
  return queryMany(
    `SELECT t.id, t.name, t.is_active, t.is_featured, ${target === 'categories' ? 'p.name' : 'NULL'} AS parent_name,
            (SELECT COUNT(*)::int FROM products x WHERE x.${column} = t.id AND NOT x.is_draft) AS product_count
       FROM ${target} t ${target === 'categories' ? 'LEFT JOIN categories p ON p.id = t.parent_category_id' : ''}
      WHERE ${where.join(' AND ')}
      ORDER BY ${target === 'categories' ? 'COALESCE(p.name, t.name), t.parent_category_id NULLS FIRST, ' : ''}t.name
      LIMIT 2000`,
    params
  )
}

export async function GET(request: NextRequest) {
  const gate = await controlsOwner(request, 'controls:read')
  if (gate.denied) return gate.denied
  const sp = Object.fromEntries(new URL(request.url).searchParams.entries())
  if (sp.target === 'categories' || sp.target === 'brands') return NextResponse.json({ rows: await listTaxonomy(sp.target, sp) })
  let q: ReturnType<typeof buildFilterQuery>
  try {
    q = buildFilterQuery(sp)
  } catch (err) {
    const limit = await filterLimitAnswer(err)
    if (limit) return limit
    throw err
  }
  const products = await queryMany(q.sql, q.params)
  return NextResponse.json({ products: products || [] })
}

// ── POST — start a bulk change ─────────────────────────────────────────────────────────────────────────────────

async function begin(
  job: { operation: string; target: Target; value: unknown; options: Record<string, unknown>; ids: string[] },
  actor: { email: string | null; adminId: string | null },
  extra: Record<string, unknown> = {}
) {
  const t = await getTranslations('admin.core')
  try {
    const id = await startJob({ ...job, actor })
    await afterResponse(() => runTick(AFTER_BUDGET_MS))
    return NextResponse.json({ success: true, log_id: id, status: 'queued', total: job.ids.length, ...extra })
  } catch (e: any) {
    if (e instanceof ControlsBusyError) return NextResponse.json({ error: t('api.controls.jobs.busy'), code: 'busy' }, { status: 409 })
    return NextResponse.json({ error: e?.message || t('api.controls.operationFailed') }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const gate = await controlsOwner(request, 'controls:write')
  if (gate.denied) return gate.denied
  const actor = { email: gate.admin.email ?? null, adminId: gate.admin.adminId ?? null }
  const t = await getTranslations('admin.core')
  const busy = () => NextResponse.json({ error: t('api.controls.jobs.busy'), code: 'busy' }, { status: 409 })

  // A new image for one slot comes as a file → multipart. Everything else is JSON.
  if ((request.headers.get('content-type') || '').includes('multipart/form-data')) {
    let form: FormData
    try {
      form = await request.formData()
    } catch {
      return NextResponse.json({ error: t('api.controls.invalidFormData') }, { status: 400 })
    }
    const read = await readImageForm(form)
    if ('error' in read) return NextResponse.json({ error: read.error }, { status: read.status })
    // Checked before the upload is staged; the unique index decides a race.
    if (await jobBusy()) return busy()
    const options = await stageImage(read)
    return begin({ operation: 'set_images', target: 'products', value: { slot: read.slot }, options, ids: read.ids }, actor, { skipped: read.skipped })
  }

  const body = await request.json().catch(() => ({}))
  const target: Target = body.target === 'categories' || body.target === 'brands' ? body.target : 'products'
  const { operation, value } = body
  const raw: unknown[] = Array.isArray(body.ids) ? body.ids : Array.isArray(body.product_ids) ? body.product_ids : []
  const ids = [...new Set(raw.map(String))].filter(id => UUID.test(id))
  if (!operation || typeof operation !== 'string') return NextResponse.json({ error: t('api.controls.operationRequired') }, { status: 400 })
  if (!ids.length) {
    const key = target === 'products' ? 'api.controls.productIdsRequired' : 'api.controls.jobs.idsRequired'
    return NextResponse.json({ error: t(key) }, { status: 400 })
  }
  // Outside India a GST rate would raise every price (the rate there stays 0 and the entered price is the ex-GST one).
  // The region is read for these only, so no other operation waits for it.
  const indiaOnly = target === 'products' ? (INDIA_ONLY_OPS as readonly string[]).includes(operation) : !!taxonomyOp(target, operation)?.indiaOnly
  if (indiaOnly && !(await getStoreRegion().catch(() => INDIA_REGION)).isIndia) {
    const error = operation === 'set_cod_allowed' ? t('controls.abroad.codIndiaOnly') : t('controls.abroad.indiaOnly')
    return NextResponse.json({ error, code: 'india_only' }, { status: 409 })
  }
  if (operation === 'set_images') return NextResponse.json({ error: t('api.controls.imageRequired') }, { status: 400 })
  try {
    if (target === 'products') await checkProductOp(poolDb, operation, value, ids)
    else await checkTaxonomyOp(target, operation, value)
  } catch (e) {
    if (e instanceof OpValueError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }
  if (await jobBusy()) return busy()
  const options = { input: value ?? null, inherit_to_variants: body.inherit_to_variants !== false }
  return begin({ operation, target, value: value ?? null, options, ids }, actor)
}
