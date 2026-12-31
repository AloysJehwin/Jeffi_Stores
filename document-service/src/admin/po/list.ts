import { NextRequest, NextResponse } from '../../next'
import { authenticateAdmin } from '../../auth'
import { hasScope } from '../../lib/scopes'
import { queryMany, queryOne, withTransaction } from '@jeffi/tenancy'
import { round2 } from '../../lib/gst'
import { chargesGst, roundStoreLine, roundStoreMoney, roundsAsRupees } from '../../lib/doc-region'
import { PO_OPEN_SQL, PURCHASE_ORDERS_ENTITY, buildWhere, normalizeQuery, sortClause, withColumnSorts } from '@jeffi/list-filters'
import { z } from 'zod'
import { parseBody, zUuid, zCurrency } from '../../lib/validate'
import { announceLock, assertHolder, closeLock, draftLockResponse, epochFrom, lockBadges, lockNewDraft } from '../../lib/draft-locks'
import { getStoreRegion } from '../../lib/store-region'
import { mailSentPurchaseOrder } from '../../lib/po-mail'
import { zonedToday } from '@jeffi/i18n'
import { keptListPriceSql } from '@jeffi/api-contracts'
import { entryNumber, supplierSerial } from '../../lib/numbering'


const poItemSchema = z
  .object({
    product_id: zUuid,
    variant_id: zUuid.nullish(),
    sub_variant_id: zUuid.nullish(),
    quantity: z.coerce.number().positive(),
    unit_cost: zCurrency.optional(),
    tax_rate: z.coerce.number().min(0).default(0),
    product_name: z.string().nullish(),
    sku: z.string().nullish(),
    // purchase unit conversion (optional)
    purchase_unit: z.string().max(50).nullish(),
    purchase_unit_factor: z.coerce.number().positive().default(1),
    line_total_incl_gst: zCurrency.nullish(),
    gst_inclusive: z.boolean().default(true),
    // the supplier's own code for the item, printed on the PO and kept on its catalogue row
    supplier_sku: z.string().max(100).nullish(),
  })
  .refine(d => d.unit_cost != null || d.line_total_incl_gst != null, {
    message: 'Either unit_cost or line_total_incl_gst is required',
  })

const createPOSchema = z.object({
  supplier_id: zUuid,
  items: z.array(poItemSchema).min(1),
})

type OptionRow = {
  product_id: string
  name: string
  variant_id: string
  variant_sku: string | null
  sub_variant_id: string | null
  sub_variant_sku: string | null
  sub_variant_active: boolean | null
}
type Leaf = { variantId: string | null; subVariantId: string | null }

// The option a line orders: the ids it names, else the one its SKU belongs to. Null: the product has options and the
// line names none of them, so its goods would be counted on the product and on no option.
function leafOf(item: { variant_id?: string | null; sub_variant_id?: string | null; sku?: string | null }, options: OptionRow[]): Leaf | null {
  if (!options.length) return { variantId: null, subVariantId: null }
  const split = new Set(options.filter(o => o.sub_variant_active).map(o => o.variant_id))
  const leaf = (o?: OptionRow): Leaf | null => (o ? { variantId: o.variant_id, subVariantId: o.sub_variant_id } : null)
  const whole = (o: OptionRow) => !split.has(o.variant_id)
  const sku = item.sku?.trim()
  const named = item.sub_variant_id
    ? leaf(options.find(o => o.sub_variant_id === item.sub_variant_id))
    : item.variant_id && options.some(o => o.variant_id === item.variant_id && whole(o))
      ? { variantId: item.variant_id, subVariantId: null }
      : null
  if (named || !sku) return named
  const bySku = options.find(o => o.variant_sku === sku && whole(o))
  return leaf(options.find(o => o.sub_variant_sku === sku)) ?? (bySku ? { variantId: bySku.variant_id, subVariantId: null } : null)
}

export async function GET(request: NextRequest) {
  try {
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'inventory:read'))
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

    const { searchParams } = new URL(request.url)
    const page = Math.max(1, parseInt(searchParams.get('page') || '1'))
    const limit = Math.min(Math.max(1, parseInt(searchParams.get('limit') || '20') || 20), 200)
    const offset = (page - 1) * limit

    const w = buildWhere(PURCHASE_ORDERS_ENTITY, normalizeQuery(PURCHASE_ORDERS_ENTITY, searchParams))
    const where = w.conditions.length ? w.conditions.join(' AND ') : '1=1'
    const { params, nextIdx: i } = w

    // Total and the KPI strip (open POs, their value) over every matching PO, not just this page.
    const countRow = await queryOne<{ total: number; open: number; open_value: string }>(
      `SELECT COUNT(DISTINCT po.id)::int AS total,
              COUNT(DISTINCT po.id) FILTER (WHERE ${PO_OPEN_SQL})::int AS open,
              COALESCE(SUM(po.total_amount) FILTER (WHERE ${PO_OPEN_SQL}), 0) AS open_value
       FROM purchase_orders po
       JOIN suppliers s ON s.id = po.supplier_id
       WHERE ${where}`,
      params
    )
    const total = countRow?.total || 0
    const summary = { open: countRow?.open || 0, open_value: Number(countRow?.open_value || 0) }

    const rows = await queryMany<any>(
      `SELECT
         po.id, po.po_number, po.status, po.order_date, po.expected_date,
         po.subtotal, po.tax_amount, po.total_amount, po.notes, po.created_at,
         s.id AS supplier_id, s.name AS supplier_name, s.email AS supplier_email,
         COUNT(poi.id)::int AS item_count
       FROM purchase_orders po
       JOIN suppliers s ON s.id = po.supplier_id
       LEFT JOIN purchase_order_items poi ON poi.po_id = po.id
       WHERE ${where}
       GROUP BY po.id, s.id
       ${sortClause(searchParams, withColumnSorts({ sorts: PURCHASE_ORDERS_ENTITY.sorts ?? {}, defaultSql: 'po.created_at DESC', tiebreak: 'po.id DESC' }, PURCHASE_ORDERS_ENTITY))}
       LIMIT $${i} OFFSET $${i + 1}`,
      [...params, limit, offset]
    )

    // Owner badge: the draft PO's editor, or whoever is mid-receipt.
    const all = rows || []
    const draftLocks = await lockBadges(admin, 'purchase_order', all.filter(r => r.status === 'draft').map(r => r.id))
    const receiveLocks = await lockBadges(admin, 'po_receive', all.filter(r => r.status !== 'draft').map(r => r.id))
    const withLocks = all.map(r => {
      const lock = draftLocks[r.id] ?? receiveLocks[r.id]
      return lock ? { ...r, lock } : r
    })
    return NextResponse.json({ purchase_orders: withLocks, total, page, limit, summary })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}

// Sync a supplier's quoted buy-price (product_suppliers) from a PO line's cost.
// Leaf: the line's sub-variant, else its variant, else the product. Records price history by inserting a new
// dated row on change, creates the link if none exists. Never flips is_preferred.
// Also denormalizes the price's leaf supplier_id cache. Runs in the PO-create transaction.
async function syncSupplierPriceFromPO(
  client: import('pg').PoolClient,
  args: {
    productId: string
    variantId: string | null
    subVariantId: string | null
    supplierId: string
    unitCost: number
    poNumber: string
    purchaseUnit: string | null
    purchaseUnitFactor: number
    supplierSku?: string | null
  }
) {
  const {
    productId,
    variantId,
    subVariantId,
    supplierId,
    unitCost,
    poNumber,
    purchaseUnit,
    purchaseUnitFactor,
  } = args
  const supplierSku = args.supplierSku?.trim() || null
  if (!productId || !supplierId) return
  if (!Number.isFinite(unitCost) || unitCost < 0) return

  const cost = Math.round(unitCost * 100) / 100 // product_suppliers.unit_cost is numeric(12,2)
  // Priced in the store's currency, as the PO row is (public.store_currency()).

  const cur = await client.query<{ id: string; unit_cost: string }>(
    `SELECT id, unit_cost FROM product_suppliers
     WHERE product_id = $1
       AND variant_id IS NOT DISTINCT FROM $2::uuid
       AND sub_variant_id IS NOT DISTINCT FROM $3::uuid
       AND supplier_id = $4 AND is_active = true
     ORDER BY effective_date DESC, created_at DESC LIMIT 1`,
    [productId, variantId, subVariantId, supplierId]
  )
  const existing = cur.rows[0]
  const note = `Auto-synced from PO ${poNumber}`
  const pUnit = purchaseUnit || null
  // The supplier's list price stays; the discount becomes the one this price gives.
  const kept = keptListPriceSql('ps', '$2::numeric')
  const pFactor = Number.isFinite(purchaseUnitFactor) && purchaseUnitFactor > 0 ? purchaseUnitFactor : 1

  if (!existing) {
    await client.query(
      `INSERT INTO product_suppliers
         (product_id, variant_id, sub_variant_id, supplier_id, unit_cost, currency, gst_inclusive, is_preferred, notes, purchase_unit, purchase_unit_factor, supplier_sku)
       VALUES ($1, $2, $3, $4, $5, (SELECT public.store_currency()), false, false, $6, $7, $8, $9)`,
      [productId, variantId, subVariantId, supplierId, cost, note, pUnit, pFactor, supplierSku]
    )
  } else if (Number(existing.unit_cost) !== cost) {
    // Price changed → deactivate old, insert a new dated row (preserve history). The preferred flag,
    // MOQ, lead time, supplier code, list price and hand-written notes carry over to the new row.
    const prev = await client.query<{ was_preferred: boolean }>(
      `UPDATE product_suppliers ps SET is_active = false, is_preferred = false, updated_at = NOW()
       FROM (SELECT id, is_preferred FROM product_suppliers WHERE id = $1) old
       WHERE ps.id = old.id RETURNING old.is_preferred AS was_preferred`,
      [existing.id]
    )
    await client.query(
      `INSERT INTO product_suppliers
         (product_id, variant_id, sub_variant_id, supplier_id, unit_cost, currency, gst_inclusive, is_preferred, notes,
          purchase_unit, purchase_unit_factor, moq, lead_time_days, supplier_sku, list_price, discount_pct)
       SELECT product_id, variant_id, sub_variant_id, supplier_id, $2, (SELECT public.store_currency()), false, $3,
              CASE WHEN notes IS NULL OR notes LIKE 'Auto-synced from PO %' THEN $4 ELSE notes END,
              $5, $6, moq, lead_time_days, COALESCE($7, supplier_sku), ${kept.list_price}, ${kept.discount_pct}
       FROM product_suppliers ps WHERE id = $1`,
      [existing.id, cost, prev.rows[0]?.was_preferred === true, note, pUnit, pFactor, supplierSku]
    )
  } else {
    // Cost unchanged, but keep the remembered purchase unit/factor (and the supplier's code, when the
    // line has one) current so the next PO for this supplier+product prefills them.
    await client.query(
      `UPDATE product_suppliers SET purchase_unit = $2, purchase_unit_factor = $3,
              supplier_sku = COALESCE($4, supplier_sku), updated_at = NOW()
       WHERE id = $1 AND (purchase_unit IS DISTINCT FROM $2 OR purchase_unit_factor IS DISTINCT FROM $3
                          OR ($4::text IS NOT NULL AND supplier_sku IS DISTINCT FROM $4))`,
      [existing.id, pUnit, pFactor, supplierSku]
    )
  }
}

export async function POST(request: NextRequest) {
  try {
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'inventory:write'))
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

    const body = await request.json()

    const parsed = parseBody(createPOSchema, body, 'POST /api/admin/inventory/po')
    if (!parsed.ok) return parsed.response

    const { supplier_id } = parsed.data
    const { order_date, expected_date, notes, status = 'draft' } = body
    // The new-PO draft this was built from (promoted in the same transaction).
    const draftId: string | null = typeof body.draft_id === 'string' && body.draft_id ? body.draft_id : null

    if (!supplier_id) return NextResponse.json({ error: 'supplier_id is required' }, { status: 400 })

    // The PO number's day and a missing order date are the store's day; its amounts are in the store's currency.
    const region = await getStoreRegion()
    const { timeZone, currency } = region
    // Without Indian GST a cost is the whole cost, whatever rate the request carries.
    const items = chargesGst(region) ? parsed.data.items : parsed.data.items.map(item => ({ ...item, tax_rate: 0 }))

    const options = await queryMany<OptionRow>(
      `SELECT p.id::text AS product_id, p.name, pv.id::text AS variant_id, pv.sku AS variant_sku,
              sv.id::text AS sub_variant_id, sv.sku AS sub_variant_sku, sv.is_active AS sub_variant_active
       FROM products p
       JOIN product_variants pv ON pv.product_id = p.id
       LEFT JOIN product_sub_variants sv ON sv.variant_id = pv.id
       WHERE p.id = ANY($1::uuid[]) AND p.has_variants`,
      [[...new Set(items.map(i => i.product_id))]]
    )
    const leaves = items.map(i => leafOf(i, (options ?? []).filter(o => o.product_id === i.product_id)))
    const unnamed = leaves.indexOf(null)
    if (unnamed >= 0) {
      const product = options.find(o => o.product_id === items[unnamed].product_id)!.name
      return NextResponse.json({ error: `Choose the option you are ordering of ${product}`, code: 'po_option_missing', product }, { status: 400 })
    }

    const today = zonedToday(timeZone)
    const poNumber = await entryNumber('purchase_order', { supplier: await supplierSerial(supplier_id) }, async () => {
      const datePart = today.replace(/-/g, '')
      const countRow = await queryOne<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM purchase_orders WHERE po_number LIKE $1`,
        [`PO-${datePart}-%`]
      )
      return `PO-${datePart}-${String((countRow?.cnt || 0) + 1).padStart(4, '0')}`
    })

    let subtotal = 0
    let taxAmount = 0
    const resolvedItems = items.map((item, i) => {
      const factor = item.purchase_unit_factor ?? 1
      const baseQty = item.quantity * factor
      const gstRate = item.tax_rate ?? 0

      let unitCost: number
      const lineTotalInclGst: number | null = item.line_total_incl_gst ?? null

      if (lineTotalInclGst != null) {
        const totalExGst = item.gst_inclusive ? lineTotalInclGst / (1 + gstRate / 100) : lineTotalInclGst
        unitCost = totalExGst / baseQty
      } else {
        unitCost = item.unit_cost!
      }

      // Outside INR each line's net and tax sit at the currency's minor unit, so the lines add up to the PO's totals.
      const lineExGst = roundStoreLine(unitCost * baseQty, currency)
      const lineTax = roundStoreLine(lineExGst * (gstRate / 100), currency)
      subtotal += lineExGst
      taxAmount += lineTax

      return { ...item, ...leaves[i]!, resolvedUnitCost: unitCost, baseQty, factor, lineTotal: lineExGst + lineTax }
    })
    const totalAmount = subtotal + taxAmount

    const po = await withTransaction(async client => {
      const poRow = await client.query<{ id: string }>(
        `INSERT INTO purchase_orders (po_number, supplier_id, status, order_date, expected_date, notes, subtotal, tax_amount, total_amount, currency)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,(SELECT public.store_currency())) RETURNING id`,
        [
          poNumber,
          supplier_id,
          status,
          order_date || today,
          expected_date || null,
          notes || null,
          roundStoreMoney(subtotal, currency),
          roundStoreMoney(taxAmount, currency),
          roundStoreMoney(totalAmount, currency),
        ]
      )
      const poId = poRow.rows[0]?.id

      for (const item of resolvedItems) {
        const { resolvedUnitCost, baseQty, factor, variantId, subVariantId } = item
        const tax = item.tax_rate ?? 0
        // INR keeps the rounded product it always stored; elsewhere the line is its rounded net plus tax.
        const total = roundsAsRupees(currency)
          ? round2(baseQty * resolvedUnitCost * (1 + tax / 100))
          : roundStoreMoney(item.lineTotal, currency)

        await client.query(
          `INSERT INTO purchase_order_items
             (po_id, product_id, variant_id, sub_variant_id, product_name, sku, quantity, unit_cost, tax_rate, total_cost,
              purchase_unit, purchase_unit_factor, line_total_incl_gst, gst_inclusive, supplier_sku)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
          [
            poId,
            item.product_id,
            variantId,
            subVariantId,
            item.product_name,
            item.sku || null,
            baseQty,
            Math.round(resolvedUnitCost * 1000000) / 1000000,
            tax,
            total,
            item.purchase_unit || null,
            factor,
            item.line_total_incl_gst ?? null,
            item.gst_inclusive ?? true,
            item.supplier_sku?.trim() || null,
          ]
        )

        // Auto-sync the supplier's quoted buy-price for this leaf from the PO line cost.
        await syncSupplierPriceFromPO(client, {
          productId: item.product_id,
          variantId: subVariantId ? null : variantId,
          subVariantId,
          supplierId: supplier_id,
          unitCost: resolvedUnitCost,
          poNumber,
          purchaseUnit: item.purchase_unit || null,
          purchaseUnitFactor: factor,
          supplierSku: item.supplier_sku,
        })
      }
      // Creating the PO publishes the caller's new-PO draft; a draft PO is the creator's to edit.
      let draftLock = null
      if (draftId) {
        draftLock = await assertHolder(client, admin, 'po_new', draftId, { epoch: epochFrom(request) })
        await client.query(`DELETE FROM po_drafts WHERE id = $1 AND promoted_po_id IS NULL`, [draftId])
        await closeLock(client, admin, 'po_new', draftId, 'published')
      }
      return { id: poId, draftLock }
    })
    if (draftId) await announceLock(admin, 'po_new', draftId, po?.draftLock)
    if (status === 'draft' && po?.id) await lockNewDraft(admin, 'purchase_order', po.id)
    // Made as sent, it goes to the supplier like one that is marked as sent later.
    const mail = status === 'sent' && po?.id ? await mailSentPurchaseOrder(po.id) : null

    return NextResponse.json({ success: true, id: po?.id, po_number: poNumber, ...mail })
  } catch (err: any) {
    const locked = draftLockResponse(err)
    if (locked) return locked
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}
