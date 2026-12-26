import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne, queryMany, withTransaction } from '@/lib/shared/db'
import { logStockMovement } from '@/lib/orders/inventory'
import { restoreNonPerishableShelfStock, syncPerishableStock } from '@/lib/catalog/shelf'
import { adminApi } from '@/lib/i18n/api-text'
import { localizeForStaff, STAFF_PRODUCT_LINE } from '@/lib/i18n/content/staff'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'invoices:read'))
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

    const { id } = await params

    const [sale, items] = await Promise.all([
      queryOne<any>(`SELECT * FROM cash_sales WHERE id = $1`, [id]),
      queryMany<any>(`SELECT * FROM cash_sale_items WHERE sale_id = $1 ORDER BY created_at`, [id]),
    ])

    if (!sale) return NextResponse.json({ error: await adminApi('saleNotFound') }, { status: 404 })

    // What the goods cost the store is for Finance, not for everyone who may read an invoice.
    const lines = (items || []).map(({ cost_amount: _cost, ...line }) => line)
    return NextResponse.json({ sale, items: await localizeForStaff(lines, STAFF_PRODUCT_LINE) })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'invoices:write'))
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

    const { id } = await params
    const body = await request.json()
    if (body.action !== 'cancel') return NextResponse.json({ error: await adminApi('unknownAction') }, { status: 400 })

    await withTransaction(async client => {
      const sale = await client.query(`SELECT status FROM cash_sales WHERE id = $1 FOR UPDATE`, [id])
      if (!sale.rows[0]) throw new Error('Sale not found')
      if (sale.rows[0].status === 'cancelled') throw new Error('Sale is already cancelled')

      await client.query(
        `UPDATE cash_sales SET status = 'cancelled', payment_status = 'cancelled', updated_at = now() WHERE id = $1`,
        [id]
      )

      // What the sale took, in pieces, from its own movements. A sale made with stock checks off has none, so
      // nothing goes back. The shared deduction logs them as 'order'; sales before 18 July 2026 as 'cash_sale'.
      const taken = await client.query<{
        product_id: string
        variant_id: string | null
        sub_variant_id: string | null
        batch_id: string | null
        serial_number: string | null
        quantity: string
        tracked: boolean
      }>(
        `SELECT it.product_id, it.variant_id, it.sub_variant_id, it.batch_id, it.serial_number,
                -it.quantity_change AS quantity, (p.perishable OR p.serialized) AS tracked
           FROM inventory_transactions it
           JOIN products p ON p.id = it.product_id
          WHERE it.reference_type IN ('order', 'cash_sale') AND it.reference_id = $1 AND it.transaction_type = 'sale'`,
        [id]
      )

      for (const item of taken.rows) {
        const qty = parseFloat(item.quantity)
        let stockBefore = 0
        let batch: { lot_number: string | null; expiry_date: string | null } | undefined
        if (item.batch_id) {
          const br = await client.query<{ quantity_remaining: string }>(
            `SELECT quantity_remaining FROM product_batches WHERE id = $1 FOR UPDATE`,
            [item.batch_id]
          )
          stockBefore = parseFloat(br.rows[0]?.quantity_remaining ?? '0') || 0
          const batchUpd = await client.query<{ lot_number: string | null; expiry_date: string | null }>(
            `UPDATE product_batches SET quantity_remaining = quantity_remaining + $1, updated_at = NOW() WHERE id = $2 RETURNING lot_number, expiry_date`,
            [qty, item.batch_id]
          )
          batch = batchUpd.rows[0]
        } else if (item.sub_variant_id) {
          const row = await client.query<{ inventory_quantity: number }>(
            `SELECT inventory_quantity FROM product_sub_variants WHERE id = $1 FOR UPDATE`,
            [item.sub_variant_id]
          )
          stockBefore = parseFloat(row.rows[0]?.inventory_quantity as any) || 0
          await client.query(
            `UPDATE product_sub_variants SET inventory_quantity = inventory_quantity + $1 WHERE id = $2`,
            [qty, item.sub_variant_id]
          )
        } else if (item.variant_id) {
          const row = await client.query<{ inventory_quantity: number }>(
            `SELECT inventory_quantity FROM product_variants WHERE id = $1 FOR UPDATE`,
            [item.variant_id]
          )
          stockBefore = parseFloat(row.rows[0]?.inventory_quantity as any) || 0
          await client.query(`UPDATE product_variants SET inventory_quantity = inventory_quantity + $1 WHERE id = $2`, [
            qty,
            item.variant_id,
          ])
        } else {
          const row = await client.query<{ inventory_quantity: number }>(
            `SELECT inventory_quantity FROM products WHERE id = $1 FOR UPDATE`,
            [item.product_id]
          )
          stockBefore = parseFloat(row.rows[0]?.inventory_quantity as any) || 0
          await client.query(`UPDATE products SET inventory_quantity = inventory_quantity + $1 WHERE id = $2`, [
            qty,
            item.product_id,
          ])
        }

        await logStockMovement(client, {
          productId: item.product_id,
          variantId: item.variant_id,
          subVariantId: item.sub_variant_id,
          transactionType: 'return',
          quantityChange: qty,
          referenceType: 'cash_sale',
          referenceId: id,
          currentStock: stockBefore,
          batchId: item.batch_id,
          lotNumber: batch?.lot_number ?? null,
          expiryDate: batch?.expiry_date ?? null,
          serialNumber: item.serial_number,
        })
        // Tracked stock is shelved from its batches below.
        if (!item.tracked)
          await restoreNonPerishableShelfStock(client, item.product_id, item.variant_id, item.sub_variant_id, qty, null, id)
      }

      // Reset serialized units back to in_stock. The deduction marked them sold
      // with order_id = saleId (the helper uses order_id for both orders and cash
      // sales), so unlink by that id. Without this, cancelled cash-sale serials
      // stay 'sold' forever.
      await client.query(
        `UPDATE product_serials
         SET status = 'in_stock', order_id = NULL, order_item_id = NULL, sold_at = NULL, updated_at = NOW()
         WHERE order_id = $1`,
        [id]
      )

      // Sync shelf_stock for perishable/serialized products
      const synced = new Set<string>()
      for (const item of taken.rows) {
        if (!item.tracked) continue
        const key = `${item.product_id}:${item.variant_id || ''}:${item.sub_variant_id || ''}`
        if (synced.has(key)) continue
        synced.add(key)
        await syncPerishableStock(client, item.product_id, item.variant_id, item.sub_variant_id)
      }
    })

    return NextResponse.json({ success: true })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}
