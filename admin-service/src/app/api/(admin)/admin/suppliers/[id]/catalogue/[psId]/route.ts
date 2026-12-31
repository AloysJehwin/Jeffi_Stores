import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { queryMany, queryOne, withTransaction } from '@/lib/shared/db'
import { adminApi } from '@/lib/i18n/api-text'
import { LINK_COLUMNS, linkPatch, pricedPatch, removeLink, saveLink, type LinkRow } from '@/lib/purchasing/supplier-catalogue'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
type Params = { params: Promise<{ id: string; psId: string }> }

const live = (id: string, psId: string) =>
  UUID.test(id) && UUID.test(psId)
    ? queryOne<LinkRow>(`SELECT ${LINK_COLUMNS} FROM product_suppliers WHERE id = $1 AND supplier_id = $2 AND is_active = TRUE`, [psId, id])
    : Promise.resolve(null)

/** A catalogue line's price history with this supplier, and its last purchases from them. */
export async function GET(request: NextRequest, { params }: Params) {
  const admin = await requireAdminScope(request, 'inventory:read')
  if (admin instanceof NextResponse) return admin
  const { id, psId } = await params
  try {
    const link = UUID.test(id) && UUID.test(psId)
      ? await queryOne<LinkRow>(`SELECT ${LINK_COLUMNS} FROM product_suppliers WHERE id = $1 AND supplier_id = $2`, [psId, id])
      : null
    if (!link) return NextResponse.json({ error: await adminApi('supplierLinkNotFound') }, { status: 404 })
    const leaf = [link.product_id, link.variant_id, link.sub_variant_id, link.supplier_id]
    const [prices, purchases] = await Promise.all([
      queryMany<Record<string, unknown>>(
        `SELECT id, unit_cost, list_price, discount_pct, gst_inclusive, effective_date::text AS effective_date, is_active, notes, purchase_unit,
                purchase_unit_factor, supplier_sku
         FROM product_suppliers
         WHERE product_id = $1 AND variant_id IS NOT DISTINCT FROM $2::uuid AND sub_variant_id IS NOT DISTINCT FROM $3::uuid
           AND supplier_id = $4 AND unit_cost > 0
         ORDER BY effective_date DESC, created_at DESC LIMIT 50`,
        leaf
      ),
      // PO lines keep the parent variant on a sub-variant line.
      queryMany<Record<string, unknown>>(
        `SELECT po.id AS po_id, po.po_number, po.order_date::text AS order_date, po.status, poi.quantity, poi.unit_cost,
                poi.purchase_unit, poi.purchase_unit_factor
         FROM purchase_order_items poi JOIN purchase_orders po ON po.id = poi.po_id
         WHERE po.supplier_id = $4 AND poi.product_id = $1 AND poi.sub_variant_id IS NOT DISTINCT FROM $3::uuid
           AND ($3::uuid IS NOT NULL OR poi.variant_id IS NOT DISTINCT FROM $2::uuid)
         ORDER BY po.order_date DESC, po.created_at DESC LIMIT 10`,
        leaf
      ),
    ])
    return NextResponse.json({ prices, purchases })
  } catch (err) {
    console.error('[supplier catalogue history]', err)
    return NextResponse.json({ error: await adminApi('internalServerError') }, { status: 500 })
  }
}

/** Edits a catalogue line. A new price starts a new dated row, so the old one stays in the history. */
export async function PATCH(request: NextRequest, { params }: Params) {
  const admin = await requireAdminScope(request, 'inventory:write')
  if (admin instanceof NextResponse) return admin
  const { id, psId } = await params
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object') return NextResponse.json({ error: await adminApi('invalidJson') }, { status: 400 })
  const { patch, error } = linkPatch(body)
  if (error) return NextResponse.json({ error: await adminApi('supplierPriceFieldInvalid', { field: error }) }, { status: 400 })
  try {
    const cur = await live(id, psId)
    if (!cur) return NextResponse.json({ error: await adminApi('supplierLinkNotFound') }, { status: 404 })
    const priced = pricedPatch(cur, patch)
    if (!priced) return NextResponse.json({ error: await adminApi('unitCostMustBeANonNegative') }, { status: 400 })
    const result = await withTransaction(client => saveLink(client, cur, priced))
    return NextResponse.json({ success: true, ...result })
  } catch (err) {
    console.error('[supplier catalogue edit]', err)
    return NextResponse.json({ error: await adminApi('internalServerError') }, { status: 500 })
  }
}

/** Takes the line off the catalogue; its price history stays. */
export async function DELETE(request: NextRequest, { params }: Params) {
  const admin = await requireAdminScope(request, 'inventory:write')
  if (admin instanceof NextResponse) return admin
  const { id, psId } = await params
  try {
    const cur = await live(id, psId)
    if (!cur) return NextResponse.json({ error: await adminApi('supplierLinkNotFound') }, { status: 404 })
    await withTransaction(client => removeLink(client, cur))
    return NextResponse.json({ success: true })
  } catch (err) {
    console.error('[supplier catalogue remove]', err)
    return NextResponse.json({ error: await adminApi('internalServerError') }, { status: 500 })
  }
}
