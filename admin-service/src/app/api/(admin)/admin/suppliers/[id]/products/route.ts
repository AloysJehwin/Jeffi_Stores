import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { queryOne, withTransaction } from '@/lib/shared/db'
import { adminApi } from '@/lib/i18n/api-text'
import { CATALOGUE_DAYS, type Leaf } from '@/lib/purchasing/supplier-catalogue'
import {
  MAX_ADD, addProducts, dropProduct, dropProducts, pickableLeaves, pickableProducts, suggestedProducts, supplierProductCount,
  supplierProductLeaves, supplierProducts,
} from '@/lib/purchasing/supplier-products'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
type Params = { params: Promise<{ id: string }> }

const isSupplier = async (id: string) => UUID.test(id) && !!(await queryOne(`SELECT id FROM suppliers WHERE id = $1`, [id]))
const whole = (v: string | null, fallback: number, max: number) => Math.min(max, Math.max(1, Math.trunc(Number(v)) || fallback))

/** A product or one of its options, as a link names it: a sub-variant without its parent variant. */
function leafOf(v: { product_id?: unknown; variant_id?: unknown; sub_variant_id?: unknown } | null): Leaf | null {
  const [product, variant, sub] = [v?.product_id, v?.variant_id, v?.sub_variant_id].map(x => (x ? String(x) : null))
  if (!product || [product, variant, sub].some(x => x && !UUID.test(x))) return null
  return { product_id: product, variant_id: sub ? null : variant, sub_variant_id: sub }
}

/**
 * One page of the supplier's products (?page, ?limit, ?q). ?count=1 answers how many there are, ?suggested=1 those to
 * order again now, ?keys=1 every product that matches ?q. ?pick=1 a page of all products for choosing new ones, with the
 * product list's filters, ?sort and ?dir; with ?keys=1 every one of them not on the list yet.
 */
export async function GET(request: NextRequest, { params }: Params) {
  const admin = await requireAdminScope(request, 'inventory:read')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  try {
    if (!(await isSupplier(id))) return NextResponse.json({ error: await adminApi('supplierNotFound') }, { status: 404 })
    const sp = request.nextUrl.searchParams
    if (sp.get('count')) return NextResponse.json({ total: await supplierProductCount(id) })
    if (sp.get('suggested')) return NextResponse.json({ rows: await suggestedProducts(id) })
    const page = {
      q: (sp.get('q') || '').trim().slice(0, 100),
      page: whole(sp.get('page'), 1, 100_000),
      limit: whole(sp.get('limit'), 10, 50),
    }
    if (sp.get('pick')) {
      const pick = { filters: sp, sort: sp.get('sort'), dir: sp.get('dir') }
      return NextResponse.json(sp.get('keys') ? await pickableLeaves(id, page.q, pick) : await pickableProducts(id, page, pick))
    }
    if (sp.get('keys')) return NextResponse.json(await supplierProductLeaves(id, page.q))
    return NextResponse.json({ ...(await supplierProducts(id, page)), days: CATALOGUE_DAYS })
  } catch (err) {
    console.error('[supplier products]', err)
    return NextResponse.json({ error: await adminApi('internalServerError') }, { status: 500 })
  }
}

/**
 * Puts products on the supplier's list: { items: [{ product_id, variant_id, sub_variant_id }] }; { remove: [...] } takes
 * them off it, as DELETE does one.
 */
export async function POST(request: NextRequest, { params }: Params) {
  const admin = await requireAdminScope(request, 'inventory:write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  const body = await request.json().catch(() => null)
  if (Array.isArray(body?.remove)) return removeMany(id, body.remove)
  const items = Array.isArray(body?.items) ? (body.items as Parameters<typeof leafOf>[0][]).map(leafOf) : []
  if (!items.length || items.length > MAX_ADD) return NextResponse.json({ error: await adminApi('invalidRequest') }, { status: 400 })
  if (items.includes(null)) return NextResponse.json({ error: await adminApi('productNotFound') }, { status: 400 })
  try {
    if (!(await isSupplier(id))) return NextResponse.json({ error: await adminApi('supplierNotFound') }, { status: 404 })
    const { known, added } = await withTransaction(client => addProducts(client, id, items as Leaf[]))
    if (!known) return NextResponse.json({ error: await adminApi('productNotFound') }, { status: 404 })
    return NextResponse.json({ success: true, added })
  } catch (err) {
    console.error('[supplier products add]', err)
    return NextResponse.json({ error: await adminApi('internalServerError') }, { status: 500 })
  }
}

async function removeMany(id: string, raw: Parameters<typeof leafOf>[0][]) {
  const leaves = raw.map(leafOf)
  if (!leaves.length || leaves.length > MAX_ADD) return NextResponse.json({ error: await adminApi('invalidRequest') }, { status: 400 })
  if (leaves.includes(null)) return NextResponse.json({ error: await adminApi('productNotFound') }, { status: 400 })
  const once = [...new Map((leaves as Leaf[]).map(l => [`${l.product_id}:${l.sub_variant_id ?? l.variant_id ?? ''}`, l])).values()]
  try {
    if (!(await isSupplier(id))) return NextResponse.json({ error: await adminApi('supplierNotFound') }, { status: 404 })
    return NextResponse.json({ success: true, ...(await withTransaction(client => dropProducts(client, id, once))) })
  } catch (err) {
    console.error('[supplier products remove many]', err)
    return NextResponse.json({ error: await adminApi('internalServerError') }, { status: 500 })
  }
}

/** Takes one product off the list (?product_id, ?variant_id, ?sub_variant_id). It stays off until somebody adds it again. */
export async function DELETE(request: NextRequest, { params }: Params) {
  const admin = await requireAdminScope(request, 'inventory:write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  const leaf = leafOf(Object.fromEntries(request.nextUrl.searchParams))
  if (!leaf) return NextResponse.json({ error: await adminApi('productNotFound') }, { status: 400 })
  try {
    if (!(await isSupplier(id))) return NextResponse.json({ error: await adminApi('supplierNotFound') }, { status: 404 })
    if (!(await withTransaction(client => dropProduct(client, id, leaf))))
      return NextResponse.json({ error: await adminApi('supplierLinkNotFound') }, { status: 404 })
    return NextResponse.json({ success: true })
  } catch (err) {
    console.error('[supplier products remove]', err)
    return NextResponse.json({ error: await adminApi('internalServerError') }, { status: 500 })
  }
}
