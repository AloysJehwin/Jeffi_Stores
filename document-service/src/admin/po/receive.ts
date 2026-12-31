import { NextRequest, NextResponse } from '../../next'
import { resolveGrainUnit } from '../../lib/selling-unit'
import { authenticateAdmin } from '../../auth'
import { hasScope } from '../../lib/scopes'
import { queryOne, queryMany, getClient } from '@jeffi/tenancy'
import { announceLock, assertHolder, closeLock, draftLockResponse, epochFrom } from '../../lib/draft-locks'
import { roundStoreMoney } from '../../lib/doc-region'
import { logStockMovement, updateWeightedAvgCost, recomputeStockStatusForProduct } from '../../lib/inventory'
import { adjustStock, syncPerishableStock, getOrCreateOpenShelf } from '../../lib/shelf'
import { sendPOReceiveNotificationEmail } from '../../lib/mail'
import { mailOutcome } from '../../lib/mail-outcome'
import { purchaseOrderLines } from '../../lib/po-lines'
import { z } from 'zod'
import { parseBody, zUuid } from '../../lib/validate'
import { getStoreRegion } from '../../lib/store-region'
import { zonedToday } from '@jeffi/i18n'
import { markReceived } from '../../lib/po-shipments'
import { entryNumber, supplierSerial } from '../../lib/numbering'

class ShipmentGone extends Error {}


interface BillLine { tax_rate: string; quantity: string; ordered_cost: string; total_cost: string; quantity_received: string; unit_cost: string }

/** What the received goods cost. At the order's own price a line counts by its share of the order's total, since the
 *  price of one piece is saved rounded: 20 pieces for ₹1,600.00 are not 20 times ₹67.80 plus tax. */
const supplierBill = (rows: BillLine[]) =>
  rows.reduce((sum, r) => {
    const got = Number(r.quantity_received)
    const withTax = 1 + (Number(r.tax_rate) || 0) / 100
    const atOrderPrice = r.unit_cost === r.ordered_cost && Number(r.quantity) > 0
    const total = atOrderPrice ? (Number(r.total_cost) * got) / Number(r.quantity) : got * Number(r.unit_cost) * withTax
    return { net: sum.net + total / withTax, total: sum.total + total }
  }, { net: 0, total: 0 })

type ShelfMiss = { item: { po_item_id: string; product_id: string }; error?: string }

// Each line by its name on the PO; its product id only if the line can't be read.
async function shelfWarningText(misses: ShelfMiss[]): Promise<string[]> {
  if (!misses.length) return []
  const rows = await queryMany<{ id: string; name: string }>(
    `SELECT id::text AS id, product_name AS name FROM purchase_order_items WHERE id = ANY($1::uuid[])`,
    [misses.map(m => m.item.po_item_id)]
  ).catch(() => null)
  const names = new Map((rows ?? []).map(r => [r.id, r.name]))
  return misses.map(({ item, error }) => {
    const name = names.get(item.po_item_id) || `product ${item.product_id}`
    return error ? `Shelf update failed for ${name}: ${error}` : `No shelf location for ${name} — stock added but not placed on a shelf.`
  })
}

const NO_COST = 'Unit cost is required'

const postSchema = z.object({
  warehouse_id: zUuid.nullish(),
  // The supplier's shipment these goods came in, when received against one.
  shipment_id: zUuid.nullish(),
  items: z
    .array(
      z.object({
        po_item_id: zUuid,
        product_id: zUuid,
        variant_id: zUuid.nullish(),
        sub_variant_id: zUuid.nullish(),
        quantity_received: z.coerce.number().positive(),
        // An emptied field arrives as null, which would coerce to 0 and drag the cost price down; free goods say 0.
        unit_cost: z.union([z.number(), z.string().trim().min(1, NO_COST)], { error: NO_COST }).pipe(z.coerce.number<string | number>().min(0)),
        purchase_unit_factor: z.coerce.number().positive().default(1),
        lot_number: z.string().nullish(),
        manufacture_date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .nullish(),
        expiry_date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .nullish(),
        location_id: zUuid.nullish(),
        serial_numbers: z.array(z.string().min(1)).nullish(),
      })
    )
    .min(1, 'At least one item is required'),
})

// The bill falls due the supplier's payment terms (days) after the goods arrive.
function billDueDate(received: string, terms: unknown): string | null {
  const days = Number(terms)
  const at = Date.parse(`${String(received).slice(0, 10)}T00:00:00Z`)
  if (terms == null || !Number.isInteger(days) || days < 0 || !Number.isFinite(at)) return null
  return new Date(at + days * 86400000).toISOString().slice(0, 10)
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'inventory:write'))
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

    const body = await request.json()
    const { received_date, notes } = body

    const parsed = parseBody(postSchema, body, 'POST /api/admin/inventory/po/[id]/receive')
    if (!parsed.ok) return parsed.response
    const { items, warehouse_id: warehouseId, shipment_id: shipmentId } = parsed.data

    // Default missing location_id to the warehouse's open shelf
    if (warehouseId) {
      const wRow = await queryOne<{ code: string }>(`SELECT code FROM warehouses WHERE id = $1`, [warehouseId])
      if (wRow) {
        const openShelfId = await getOrCreateOpenShelf(warehouseId, wRow.code)
        for (const item of items) {
          if (!item.location_id) item.location_id = openShelfId
        }
      }
    }

    const po = await queryOne<any>(
      `SELECT po.*, s.id AS supplier_id, s.name AS supplier_name, s.contact_name, s.email AS supplier_email,
              s.payment_terms AS supplier_payment_terms
       FROM purchase_orders po
       JOIN suppliers s ON s.id = po.supplier_id
       WHERE po.id = $1`,
      [id]
    )
    if (!po) return NextResponse.json({ error: 'PO not found' }, { status: 404 })
    if (po.status === 'cancelled') {
      return NextResponse.json({ error: 'Cannot receive against a cancelled PO' }, { status: 400 })
    }
    if (shipmentId) {
      const s = await queryOne<{ id: string }>(`SELECT id FROM po_shipments WHERE id = $1 AND po_id = $2 AND received_at IS NULL AND cancelled_at IS NULL`, [shipmentId, id])
      if (!s) return NextResponse.json({ error: 'This shipment is not open on this order' }, { status: 409 })
    }

    // The GRN number's day and a missing received date are the store's day.
    const today = zonedToday((await getStoreRegion()).timeZone)
    const grnNumber = await entryNumber('grn', { supplier: await supplierSerial(po.supplier_id), warehouse: warehouseId ? (await queryOne<{ code: string }>(`SELECT code FROM warehouses WHERE id = $1`, [warehouseId]))?.code : undefined }, async () => {
      const datePart = today.replace(/-/g, '')
      const countRow = await queryOne<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM grns WHERE grn_number LIKE $1`, [`GRN-${datePart}-%`])
      return `GRN-${datePart}-${String((countRow?.cnt || 0) + 1).padStart(4, '0')}`
    })

    let receivedAmount = 0
    for (const item of items) {
      const factor = item.purchase_unit_factor ?? 1
      const qty = item.quantity_received * factor
      const cost = item.unit_cost
      if (qty > 0) receivedAmount += qty * cost
    }

    const client = await getClient()
    try {
      await client.query('BEGIN')
      // A second receipt of the same shipment waits here and then finds it closed.
      if (shipmentId) {
        const open = await client.query(`SELECT 1 FROM po_shipments WHERE id = $1 AND po_id = $2 AND received_at IS NULL AND cancelled_at IS NULL FOR UPDATE`, [shipmentId, id])
        if (!open.rowCount) throw new ShipmentGone()
      }

      const grnRow = await client.query<{ id: string }>(
        `INSERT INTO grns (grn_number, po_id, supplier_id, received_date, notes)
         VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [grnNumber, id, po.supplier_id, received_date || today, notes || null]
      )
      const grnId = grnRow.rows[0].id
      // Someone else received or called it off since the check above: nothing of this receipt is kept.
      if (shipmentId && !(await markReceived(client, id, shipmentId, grnId))) throw new ShipmentGone()
      const batchTrackedProductIds = new Set<string>()
      const typedSerials = new Set<string>()
      // Collected for the label-printing popup: batches created + serials received.
      const createdBatchIds: string[] = []
      const createdSerials: string[] = []

      for (const item of items) {
        const factor = item.purchase_unit_factor ?? 1
        // quantity_received is in purchase units; convert to base units for stock
        const qtyReceived = item.quantity_received * factor
        if (qtyReceived <= 0) continue

        const unitCost = item.unit_cost
        const poItemId = item.po_item_id
        const productId = item.product_id
        const variantId = item.variant_id || null
        const subVariantId = item.sub_variant_id || null

        await client.query(
          `INSERT INTO grn_items (grn_id, po_item_id, product_id, variant_id, sub_variant_id, quantity_received, unit_cost, purchase_unit_factor)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [grnId, poItemId, productId, variantId, subVariantId, qtyReceived, unitCost, factor]
        )

        await updateWeightedAvgCost(client, { productId, variantId, subVariantId, qtyReceived, unitCost })

        // Fetch perishable + serialized flags
        const productRow = await client.query<{ name: string; perishable: boolean; serialized: boolean; is_digital: boolean }>(
          'SELECT name, perishable, serialized, is_digital FROM products WHERE id = $1',
          [productId]
        )
        if (productRow.rows[0]?.is_digital)
          throw new Error(`Product ${productId} is digital — it has no stock to receive`)
        const isPerishable = productRow.rows[0]?.perishable ?? false
        const isSerialised = productRow.rows[0]?.serialized ?? false
        // Serials hang off a batch and the shelf/central sync is batch-driven, so a
        // serialized receipt gets a batch even when the product is not perishable.
        const isTracked = isPerishable || isSerialised
        if (isTracked) batchTrackedProductIds.add(productId)

        // Validate serial numbers upfront (before any inserts)
        const serials = item.serial_numbers ?? []
        if (isSerialised) {
          // Serial count follows the same rule as the sale side: one serial per
          // qty_step of BASE quantity. qtyReceived is already in base units
          // (receive_qty × purchase_unit_factor), so expected = qtyReceived / qty_step.
          // The default unit of the set in force (the most specific level with units:
          // sub-variant, then variant, then product). The old lookup went through sell_unit_id, which
          // sub-variants do not have, so a sub-variant silently used its parent's step.
          const grainUnit = await resolveGrainUnit(client, { productId, variantId, subVariantId })
          const qtyStep = grainUnit && grainUnit.qty_step > 0 ? grainUnit.qty_step : 1
          const expectedSerials = Math.round(qtyReceived / (qtyStep > 0 ? qtyStep : 1))
          if (serials.filter(Boolean).length !== expectedSerials) {
            throw new Error(
              `Serial numbers for "${productRow.rows[0].name}" — expected ${expectedSerials} serial number(s), got ${serials.filter(Boolean).length}`
            )
          }
          for (const s of serials.filter(Boolean)) {
            if (typedSerials.has(s)) throw new Error(`Serial number ${s} is entered twice`)
            typedSerials.add(s)
          }
          if (serials.length > 0) {
            const dupeCheck = await client.query<{ serial_number: string }>(
              `SELECT serial_number FROM product_serials
               WHERE serial_number = ANY($2) AND (status = 'in_stock' OR (product_id = $1 AND status != 'sold'))`,
              [productId, serials]
            )
            if (dupeCheck.rows.length > 0) {
              throw new Error(
                `Duplicate serial numbers already in stock: ${dupeCheck.rows.map(r => r.serial_number).join(', ')}`
              )
            }
          }
        }

        let stockBefore = 0
        let newBatchId: string | null = null

        if (isTracked) {
          if (isPerishable && !item.expiry_date) {
            throw new Error(`Product ${productId} is perishable — expiry_date is required for GRN receive`)
          }
          // Stock lives only in product_batches; read current batch total for ledger
          const batchStockRow = await client.query<{ total: string }>(
            `SELECT COALESCE(SUM(quantity_remaining), 0)::text AS total FROM product_batches
             WHERE product_id = $1
               AND (variant_id = $2 OR ($2 IS NULL AND variant_id IS NULL))
               AND (sub_variant_id = $3 OR ($3 IS NULL AND sub_variant_id IS NULL))`,
            [productId, variantId, subVariantId]
          )
          stockBefore = parseFloat(batchStockRow.rows[0]?.total ?? '0') || 0
          const batchInsert = await client.query<{ id: string }>(
            `INSERT INTO product_batches
               (product_id, variant_id, sub_variant_id, grn_id, lot_number, manufacture_date, expiry_date, quantity, quantity_remaining, location_id)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8,$9) RETURNING id`,
            [
              productId,
              variantId,
              subVariantId,
              grnId,
              item.lot_number || null,
              item.manufacture_date || null,
              item.expiry_date || null,
              qtyReceived,
              item.location_id || null,
            ]
          )
          newBatchId = batchInsert.rows[0].id
          createdBatchIds.push(newBatchId)
        } else {
          if (subVariantId) {
            const row = await client.query<{ inventory_quantity: string }>(
              `SELECT inventory_quantity FROM product_sub_variants WHERE id = $1 FOR UPDATE`,
              [subVariantId]
            )
            stockBefore = parseFloat(row.rows[0]?.inventory_quantity ?? '0') || 0
            // A sub-variant received onto a shelf goes back on sale, even when its status is set by hand.
            await client.query(
              `UPDATE product_sub_variants
               SET inventory_quantity = COALESCE(inventory_quantity,0) + $1,
                   stock_status = CASE WHEN $3::boolean THEN 'In Stock' ELSE stock_status END
               WHERE id = $2`,
              [qtyReceived, subVariantId, !!item.location_id]
            )
          } else if (variantId) {
            const row = await client.query<{ inventory_quantity: string }>(
              `SELECT inventory_quantity FROM product_variants WHERE id = $1 FOR UPDATE`,
              [variantId]
            )
            stockBefore = parseFloat(row.rows[0]?.inventory_quantity ?? '0') || 0
            await client.query(
              `UPDATE product_variants SET inventory_quantity = COALESCE(inventory_quantity,0) + $1 WHERE id = $2`,
              [qtyReceived, variantId]
            )
          } else {
            const row = await client.query<{ inventory_quantity: string }>(
              `SELECT inventory_quantity FROM products WHERE id = $1 FOR UPDATE`,
              [productId]
            )
            stockBefore = parseFloat(row.rows[0]?.inventory_quantity ?? '0') || 0
            await client.query(
              `UPDATE products SET inventory_quantity = COALESCE(inventory_quantity,0) + $1 WHERE id = $2`,
              [qtyReceived, productId]
            )
          }
        }

        // Insert product_serials rows + one ledger entry per serial unit
        if (isSerialised && serials.length > 0) {
          for (let si = 0; si < serials.length; si++) {
            const sn = serials[si]
            createdSerials.push(sn)
            await client.query(
              `INSERT INTO product_serials
                 (product_id, variant_id, sub_variant_id, batch_id, grn_id, serial_number, receive_seq, status)
               VALUES ($1,$2,$3,$4,$5,$6,$7,'in_stock')`,
              [productId, variantId, subVariantId, newBatchId, grnId, sn, si]
            )
            await logStockMovement(client, {
              productId,
              variantId,
              subVariantId,
              transactionType: 'purchase',
              quantityChange: 1,
              referenceType: 'grn',
              referenceId: grnId,
              currentStock: stockBefore + si,
              ...(newBatchId ? { batchId: newBatchId } : {}),
              lotNumber: item.lot_number || null,
              expiryDate: item.expiry_date || null,
              serialNumber: sn,
            })
          }
        } else {
          await logStockMovement(client, {
            productId,
            variantId,
            subVariantId,
            transactionType: 'purchase',
            quantityChange: qtyReceived,
            referenceType: 'grn',
            referenceId: grnId,
            currentStock: stockBefore,
            ...(newBatchId ? { batchId: newBatchId } : {}),
            lotNumber: item.lot_number || null,
            expiryDate: item.expiry_date || null,
          })
        }

        await client.query(
          `UPDATE purchase_order_items
           SET quantity_received = COALESCE(quantity_received,0) + $1
           WHERE id = $2`,
          [qtyReceived, poItemId]
        )
      }

      const poItems = await client.query<{ quantity: string; quantity_received: string }>(
        `SELECT quantity, quantity_received FROM purchase_order_items WHERE po_id = $1`,
        [id]
      )
      const allReceived = poItems.rows.every(r => parseFloat(r.quantity_received) >= parseFloat(r.quantity))
      const anyReceived = poItems.rows.some(r => parseFloat(r.quantity_received) > 0)
      const newStatus = allReceived ? 'received' : anyReceived ? 'partial' : po.status

      await client.query(`UPDATE purchase_orders SET status = $1, updated_at = NOW() WHERE id = $2`, [newStatus, id])

      // A variant's or sub-variant's new units count in the totals above it too. For tracked items syncPerishableStock
      // sees to that.
      const raised = items.filter(i => i.variant_id && !batchTrackedProductIds.has(i.product_id))
      await client.query(
        `UPDATE product_variants pv SET inventory_quantity = s.total, updated_at = NOW()
         FROM (SELECT variant_id, SUM(inventory_quantity) AS total FROM product_sub_variants
               WHERE variant_id = ANY($1::uuid[]) AND is_active = true GROUP BY variant_id) s
         WHERE pv.id = s.variant_id`,
        [raised.filter(i => i.sub_variant_id).map(i => i.variant_id)]
      )
      await client.query(
        `UPDATE products p SET inventory_quantity = v.total
         FROM (SELECT product_id, SUM(inventory_quantity) AS total FROM product_variants
               WHERE product_id = ANY($1::uuid[]) AND is_active = true GROUP BY product_id) v
         WHERE p.id = v.product_id`,
        [raised.map(i => i.product_id)]
      )

      // If inventory_sync is ON, derive stock_status from the received quantities,
      // in-transaction (deduped per product). No-op when OFF. Covers the
      // non-perishable direct bumps (incl. the no-shelf-location case). Perishable
      // items are re-derived post-commit by syncPerishableStock → syncCentralInventory
      // (idempotent), so any pre-sync value here is harmless.
      const statusSyncedPids = new Set<string>()
      for (const item of items) {
        if (!item.product_id || statusSyncedPids.has(item.product_id)) continue
        statusSyncedPids.add(item.product_id)
        await recomputeStockStatusForProduct(client, item.product_id)
      }

      // Posting the receipt is the receive draft's holder's call; it spends the draft and its lock.
      const receiveLock = await assertHolder(client, admin, 'po_receive', id, { epoch: epochFrom(request) })
      await client.query(`DELETE FROM po_receive_drafts WHERE po_id = $1`, [id])
      await closeLock(client, admin, 'po_receive', id, 'finalized')

      await client.query('COMMIT')
      await announceLock(admin, 'po_receive', id, receiveLock)

      // Update shelf_stock for any item that had a location assigned.
      // Batch-tracked (perishable or serialized): recompute shelf_stock from
      // product_batches then sync inventory_quantity. Plain: adjustStock directly.
      const syncedPerishable = new Set<string>()
      const shelfMisses: ShelfMiss[] = []
      for (const item of items) {
        const factor = item.purchase_unit_factor ?? 1
        const qtyReceived = item.quantity_received * factor
        if (qtyReceived <= 0) continue
        try {
          if (batchTrackedProductIds.has(item.product_id)) {
            const key = `${item.product_id}:${item.variant_id || ''}:${item.sub_variant_id || ''}`
            if (!syncedPerishable.has(key)) {
              syncedPerishable.add(key)
              await syncPerishableStock(null, item.product_id, item.variant_id || null, item.sub_variant_id || null)
            }
            if (!item.location_id) shelfMisses.push({ item })
          } else if (item.location_id) {
            await adjustStock(
              item.location_id,
              item.product_id,
              item.variant_id || null,
              item.sub_variant_id || null,
              qtyReceived,
              `GRN receive — PO ${po.po_number}`,
              admin.adminId
            )
          } else {
            // Non-perishable with no shelf location: inventory_quantity was bumped but
            // shelf_stock cannot be — flag so the divergence is visible, not silent.
            shelfMisses.push({ item })
          }
        } catch (err: any) {
          shelfMisses.push({ item, error: err?.message || 'unknown error' })
        }
      }
      const shelfWarnings = await shelfWarningText(shelfMisses)

      if (receivedAmount > 0) {
        const expClient = await getClient()
        try {
          await expClient.query('BEGIN')
          const received = await expClient.query<BillLine>(
            `SELECT poi.tax_rate, poi.quantity, poi.unit_cost AS ordered_cost, poi.total_cost, gi.quantity_received, gi.unit_cost
             FROM grn_items gi
             JOIN purchase_order_items poi ON poi.id = gi.po_item_id
             WHERE gi.grn_id = $1`,
            [grnId]
          )
          // The bill is in the PO's own currency, its amounts at that currency's minor unit.
          const bill = supplierBill(received.rows)
          const billNet = roundStoreMoney(bill.net, po.currency)
          const billTotal = roundStoreMoney(bill.total, po.currency)
          const expenseNumber = await entryNumber('expense', undefined, async () => {
            const expSeq = await expClient.query<{ count: string }>('SELECT COUNT(*)::int AS count FROM expenses')
            return `EXP-${String(parseInt(expSeq.rows[0]?.count || '0') + 1).padStart(4, '0')}`
          })
          const receiveDate = received_date || today
          await expClient.query(
            `INSERT INTO expenses (expense_number, supplier_name, description, amount, tax_amount, total_amount, expense_date, status, po_id, grn_id, due_date)
             VALUES ($1,$2,$3,$4,$5,$6,$7,'unpaid',$8,$9,$10)`,
            [
              expenseNumber,
              po.supplier_name,
              `GRN ${grnNumber} — PO ${po.po_number}`,
              billNet,
              roundStoreMoney(billTotal - billNet, po.currency),
              billTotal,
              receiveDate,
              id,
              grnId,
              billDueDate(receiveDate, po.supplier_payment_terms),
            ]
          )
          await expClient.query('COMMIT')
        } catch (err) {
          await expClient.query('ROLLBACK')
        } finally {
          expClient.release()
        }
      }

      // The goods are in either way; the answer says whether the supplier's notice went.
      const mail = po?.supplier_email
        ? await mailOutcome(async () => {
          const lines = await purchaseOrderLines(id)
          const received = await queryMany<any>(`SELECT po_item_id, quantity_received, unit_cost FROM grn_items WHERE grn_id = $1`, [grnId])
          return sendPOReceiveNotificationEmail(
            po.supplier_email,
            po.contact_name || '',
            po.supplier_name,
            po.po_number,
            grnNumber,
            newStatus,
            (received || []).map((it: any) => ({
              ...lines.find((l: any) => l.id === it.po_item_id),
              quantity_received: parseFloat(it.quantity_received),
              unit_cost: parseFloat(it.unit_cost),
            }))
          )
        })
        : null

      return NextResponse.json({
        success: true,
        grn_id: grnId,
        grn_number: grnNumber,
        batch_ids: createdBatchIds,
        serial_numbers: createdSerials,
        ...(shelfWarnings.length ? { warnings: shelfWarnings } : {}),
        ...mail,
      })
    } catch (err) {
      await client.query('ROLLBACK')
      throw err
    } finally {
      client.release()
    }
  } catch (err: any) {
    if (err instanceof ShipmentGone) return NextResponse.json({ error: 'This shipment is not open on this order' }, { status: 409 })
    const locked = draftLockResponse(err)
    if (locked) return locked
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}
