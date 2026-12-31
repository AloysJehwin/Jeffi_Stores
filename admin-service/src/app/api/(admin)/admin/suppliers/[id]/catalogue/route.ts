import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { queryMany, queryOne, withTransaction } from '@/lib/shared/db'
import { adminApi } from '@/lib/i18n/api-text'
import { localizeForStaff, STAFF_PRODUCT_LINE } from '@/lib/i18n/content/staff'
import { CATALOGUE_DAYS, CATALOGUE_SQL, DEFAULT_LINK, addLink, catalogueRow, linkPatch, liveLink, pricedPatch } from '@/lib/purchasing/supplier-catalogue'
import { catalogueCsv } from '@/lib/purchasing/catalogue-csv'
import { getStoreRegion } from '@/lib/region/store-region-server'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
type Params = { params: Promise<{ id: string }> }

/** The supplier's catalogue with stock, stock on order and 30-day sales. ?q= narrows it, ?format=csv downloads it. */
export async function GET(request: NextRequest, { params }: Params) {
  const admin = await requireAdminScope(request, 'inventory:read')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  try {
    const supplier = UUID.test(id) ? await queryOne<{ name: string }>(`SELECT name FROM suppliers WHERE id = $1`, [id]) : null
    if (!supplier) return NextResponse.json({ error: await adminApi('supplierNotFound') }, { status: 404 })
    const sp = request.nextUrl.searchParams
    const q = (sp.get('q') || '').trim().slice(0, 100)
    const like = q ? `%${q.replace(/[\\%_]/g, '\\$&')}%` : null
    const raw = await queryMany<Record<string, unknown>>(CATALOGUE_SQL, [id, like, null])
    const rows = (await localizeForStaff(raw, STAFF_PRODUCT_LINE)).map(catalogueRow)
    if (sp.get('format') === 'csv') {
      const slug = supplier.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'supplier'
      return new NextResponse(catalogueCsv(rows, (await getStoreRegion()).isIndia), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${slug}-catalogue.csv"`,
        },
      })
    }
    return NextResponse.json({ rows, days: CATALOGUE_DAYS })
  } catch (err) {
    console.error('[supplier catalogue]', err)
    return NextResponse.json({ error: await adminApi('internalServerError') }, { status: 500 })
  }
}

/** Adds a product (a leaf) to the supplier's catalogue. */
export async function POST(request: NextRequest, { params }: Params) {
  const admin = await requireAdminScope(request, 'inventory:write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object') return NextResponse.json({ error: await adminApi('invalidJson') }, { status: 400 })
  const productId = String(body.product_id || '')
  const variantId = body.variant_id ? String(body.variant_id) : null
  const subVariantId = body.sub_variant_id ? String(body.sub_variant_id) : null
  if (!UUID.test(productId) || (variantId && !UUID.test(variantId)) || (subVariantId && !UUID.test(subVariantId)))
    return NextResponse.json({ error: await adminApi('productNotFound') }, { status: 400 })
  const { patch, error } = linkPatch(body)
  if (error) return NextResponse.json({ error: await adminApi('supplierPriceFieldInvalid', { field: error }) }, { status: 400 })
  const priced = pricedPatch(null, patch)
  if (priced?.unit_cost == null) return NextResponse.json({ error: await adminApi('unitCostMustBeANonNegative') }, { status: 400 })

  try {
    if (!UUID.test(id) || !(await queryOne(`SELECT id FROM suppliers WHERE id = $1`, [id])))
      return NextResponse.json({ error: await adminApi('supplierNotFound') }, { status: 404 })
    // The leaf must belong to the product. A PO line names a sub-variant with its parent variant; the link does not.
    const found = await queryOne<{ variant_id: string | null; sub_variant_id: string | null }>(
      `SELECT (SELECT pv.id FROM product_variants pv WHERE pv.id = $2::uuid AND pv.product_id = p.id) AS variant_id,
              (SELECT sv.id FROM product_sub_variants sv WHERE sv.id = $3::uuid AND sv.product_id = p.id) AS sub_variant_id
       FROM products p WHERE p.id = $1`,
      [productId, variantId, subVariantId]
    )
    if (!found) return NextResponse.json({ error: await adminApi('productNotFound') }, { status: 404 })
    if (subVariantId && !found.sub_variant_id)
      return NextResponse.json({ error: await adminApi('subVariantNotFound') }, { status: 404 })
    if (variantId && !subVariantId && !found.variant_id)
      return NextResponse.json({ error: await adminApi('variantNotFound') }, { status: 404 })
    const leaf = { product_id: productId, variant_id: subVariantId ? null : variantId, sub_variant_id: subVariantId }

    const result = await withTransaction(async client => {
      const cur = await liveLink(client, id, leaf)
      if (cur) return { exists: cur.id }
      return { id: await addLink(client, id, leaf, { ...DEFAULT_LINK, ...priced, unit_cost: priced.unit_cost! }) }
    })
    if ('exists' in result)
      return NextResponse.json({ error: await adminApi('supplierLinkExists'), id: result.exists }, { status: 409 })
    return NextResponse.json({ success: true, id: result.id })
  } catch (err) {
    console.error('[supplier catalogue add]', err)
    return NextResponse.json({ error: await adminApi('internalServerError') }, { status: 500 })
  }
}
