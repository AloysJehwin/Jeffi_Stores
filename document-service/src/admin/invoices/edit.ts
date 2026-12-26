import { invoiceUrlForOrder } from '../../lib/customer-links'
import { NextRequest, NextResponse } from '../../next'
import { authenticateAdmin } from '../../auth'
import { hasScope } from '../../lib/scopes'
import { queryOne, withTransaction } from '@jeffi/tenancy'
import { isInterStateSupply, taxOrderRows, typedCountry, writeOrderAddress, writeOrderBilling } from '@jeffi/gst'
import { OPEN_PAYMENT_FOLLOWS, TYPED_ORDER_ACCOUNT } from '@jeffi/api-contracts'
import { dayAtNoon, roundStoreMoney } from '../../lib/doc-region'
import { sendInvoiceFinalizedEmail } from '../../lib/mail'
import { mailOutcome } from '../../lib/mail-outcome'
import { isRegistered, REGISTERED } from '../../lib/invoice-correction'
import { ORDER_EXTRAS, orderTotal } from '../../lib/order-total'
import { invoiceReply } from '../../lib/reply-context'
import { resolveLineUnit } from '../../lib/inventory-deduct'
import { availableToInvoice, bookStockCorrection, piecesOnLines, stockCorrectionRefusal } from '../../lib/invoice-stock'
import { getFeatureFlags, getBusinessValues } from '../../lib/site-controls'
import { parseBody } from '../../lib/validate'
import { poLineName } from '../../lib/po-paper'
import {
  billingOf,
  customerOf,
  editInvoiceSchema,
  priceInvoiceLines,
  buildShortfall,
  formatShortfall,
  type Shortfall,
} from '../../lib/invoice-line-items'
import { announceLock, assertHolder, draftLockResponse, epochFrom, lockNewDraft } from '../../lib/draft-locks'
import { getStoreRegion } from '../../lib/store-region'
import { zonedToday } from '@jeffi/i18n'


export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'invoices:write'))
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

    const order = await queryOne<any>(
      `SELECT id, source, invoice_number, status, currency, irn, irn_status, ${ORDER_EXTRAS} FROM orders WHERE id = $1`,
      [id]
    )
    if (!order) return NextResponse.json({ error: 'Invoice not found' }, { status: 404 })
    if (order.source !== 'offline')
      return NextResponse.json({ error: 'Only offline invoices can be edited' }, { status: 400 })
    if (isRegistered(order)) return NextResponse.json({ error: REGISTERED }, { status: 409 })

    const parsed = parseBody(editInvoiceSchema, await request.json(), `PATCH /api/admin/invoices/${id}`)
    if (!parsed.ok) return parsed.response
    const {
      customerName,
      customerPhone,
      addressLine1,
      addressLine2,
      city,
      state,
      postalCode,
      buyerGstin,
      billTo,
      paymentMode,
      invoiceDate,
      notes,
      items,
    } = parsed.data
    const buyer = customerOf(parsed.data)

    const sellerStateCode = (await getBusinessValues()).businessStateCode
    // GST off ⇒ lines carry no tax and are charged at the ex-GST equivalent.
    const { gstEnabled, inventoryValidationEnabled } = await getFeatureFlags()
    const region = await getStoreRegion()
    // A reopened invoice follows the rule of today, by what it now says.
    const orderIsIgst = isInterStateSupply({ shipTo: state, billTo: billTo && region.isIndia ? { gstin: buyerGstin } : null, store: sellerStateCode })
    const priced = priceInvoiceLines(items, { gstEnabled, orderIsIgst, taxRegime: region.taxRegime, currency: order.currency })
    const processedItems = priced.lines
    const { subtotal, taxAmount, totalTaxable, totalCgst, totalSgst, totalIgst } = priced
    const totalAmount = orderTotal(subtotal, order, order.currency)
    // A draft never deducted stock — the finalize route does that in full.
    const wasDeducted = order.status !== 'draft'

    // A UPI QR draft is paid only once its QR is (the finalise records it).
    const isPaid = paymentMode !== 'credit' && !(paymentMode === 'upi_qr' && order.status === 'draft')
    const invoiceDay = invoiceDate || zonedToday(region.timeZone)
    // invoice_date is a timestamp: abroad the day is saved at noon in the store's zone, India writes the day as before.
    const effectiveDate = region.isIndia ? invoiceDay : dayAtNoon(invoiceDay, region.timeZone)

    const result = await withTransaction(async client => {
      // What an issued invoice's lines hold, before they change.
      const held = await piecesOnLines(client, id)

      // Pieces a draft's lines need; an issued invoice books its difference after the lines (bookStockCorrection),
      // refused there when short.
      const shortfalls: Shortfall[] = []
      for (const item of inventoryValidationEnabled && !wasDeducted ? processedItems : []) {
        if (!item.product_id) continue
        const line = { ...item, product_id: item.product_id }
        const { unit, baseQty, factor } = await resolveLineUnit(client, line, { defaultUnitFallback: true })
        if (baseQty <= 1e-6) continue
        const available = await availableToInvoice(client, id, line)
        // The option once: the saved name ("Mug — Blue") may hold it already.
        const s = buildShortfall(poLineName(item), unit?.unit ?? item.buy_unit, factor, baseQty, available)
        if (s) shortfalls.push(s)
      }
      const insufficientItems = shortfalls.map(formatShortfall)

      const moveToDraft = insufficientItems.length > 0

      await client.query(TYPED_ORDER_ACCOUNT, [id, parsed.data.customerId ?? null, buyer.email, buyer.phone])
      await client.query(
        `UPDATE orders SET
          customer_name = $1, customer_phone = $2, customer_email = $3,
          buyer_gstin = $4, is_igst = $5,
          subtotal = $6, tax_amount = $7, taxable_amount = $8,
          cgst_amount = $9, sgst_amount = $10, igst_amount = $11,
          total_amount = $12, payment_status = $13,
          invoice_date = $14, notes = $15,
          status = $16, invoice_number = $17,
          invoice_corrected_at = CASE WHEN $19::boolean THEN NOW() END,
          paid_via = CASE WHEN $20::text = 'cash' AND payment_status = 'paid' AND paid_via IS NULL THEN NULL ELSE $20 END,
          updated_at = NOW()
        WHERE id = $18`,
        [
          buyer.name,
          buyer.phone || null,
          buyer.email || null,
          buyerGstin || null,
          orderIsIgst,
          subtotal,
          taxAmount,
          roundStoreMoney(totalTaxable, order.currency),
          roundStoreMoney(totalCgst, order.currency),
          roundStoreMoney(totalSgst, order.currency),
          roundStoreMoney(totalIgst, order.currency),
          totalAmount,
          isPaid ? 'paid' : 'unpaid',
          effectiveDate,
          notes || null,
          moveToDraft ? 'draft' : order.status,
          moveToDraft ? null : order.invoice_number,
          id,
          !moveToDraft && !!order.invoice_number,
          // The form shows cash for a paid invoice that says no way: saving it says none either.
          paymentMode === 'credit' ? null : paymentMode,
        ]
      )

      if (moveToDraft && order.invoice_number) {
        await client.query(`DELETE FROM invoices WHERE order_id = $1`, [id])
      } else {
        // The stored PDF shows the old invoice; the next download renders the edited one.
        await client.query(`UPDATE invoices SET pdf_url = NULL WHERE order_id = $1`, [id])
      }

      const country = typedCountry(region, parsed.data.country)
      if (addressLine1 || country) {
        await writeOrderAddress(client, id, {
          name: customerName, line1: addressLine1, line2: addressLine2, city, state, postalCode, phone: customerPhone || '', country,
        })
      }
      if (billTo !== undefined) await writeOrderBilling(client, id, billTo ? billingOf(billTo, region) : null)

      await client.query(`DELETE FROM order_items WHERE order_id = $1`, [id])

      const savedItemIds: { product_id: string | null; variant_id: string | null; order_item_id: string }[] = []
      for (const item of processedItems) {
        const inserted = await client.query<{ id: string }>(
          `INSERT INTO order_items (
            order_id, product_id, product_name, product_sku, variant_id, sub_variant_id, variant_name, sub_variant_name,
            hsn_code, gst_rate, quantity, buy_unit, sold_unit, sold_unit_factor, base_quantity,
            unit_price, mrp, discount_pct, discount_amount, total_price,
            taxable_amount, cgst_amount, sgst_amount, igst_amount, tax_amount
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25) RETURNING id`,
          [
            id,
            item.product_id,
            item.product_name,
            item.product_sku,
            item.variant_id,
            item.sub_variant_id,
            item.variant_name,
            item.sub_variant_name ?? null,
            item.hsn_code,
            item.gst_rate,
            item.quantity,
            item.buy_unit,
            item.sold_unit,
            item.sold_unit_factor ?? null,
            item.base_quantity ?? null,
            item.unit_price,
            item.mrp,
            item.discount_pct,
            item.discount_amount,
            item.total_price,
            item.taxable_amount,
            item.cgst_amount,
            item.sgst_amount,
            item.igst_amount,
            item.tax_amount,
          ]
        )
        savedItemIds.push({
          product_id: item.product_id,
          variant_id: item.variant_id ?? null,
          order_item_id: inserted.rows[0].id,
        })
      }

      await bookStockCorrection(client, id, held)
      const total = (await taxOrderRows(client, id, region, true))?.total_amount ?? totalAmount
      await client.query(OPEN_PAYMENT_FOLLOWS, [id])

      // A draft is edited only by its lock holder; one this edit sent back to draft is the editor's.
      const lock = order.status === 'draft' ? await assertHolder(client, admin, 'invoice', id, { epoch: epochFrom(request) }) : null
      return { moveToDraft, insufficientItems, shortfalls, savedItemIds, lock, total }
    })
    await announceLock(admin, 'invoice', id, result.lock)
    if (result.moveToDraft && order.status !== 'draft') await lockNewDraft(admin, 'invoice', id)

    if (result.moveToDraft) {
      return NextResponse.json({
        success: true,
        movedToDraft: true,
        insufficientItems: result.insufficientItems,
        insufficientDetails: result.shortfalls,
      })
    }

    // The changed invoice goes to the customer again; the answer says whether it went.
    const mail =
      order.invoice_number && buyer.email
        ? await mailOutcome(async () =>
            sendInvoiceFinalizedEmail(
              buyer.email!,
              buyer.name,
              order.invoice_number,
              result.total,
              undefined,
              await invoiceUrlForOrder(id),
              await invoiceReply(id),
              { paid: isPaid }
            )
          )
        : null

    return NextResponse.json({ success: true, savedItemIds: result.savedItemIds, ...mail })
  } catch (err: any) {
    const locked = draftLockResponse(err)
    if (locked) return locked
    const short = stockCorrectionRefusal(err)
    if (short) return NextResponse.json(short, { status: 409 })
    console.error(`[admin/invoices/${(await params).id} PATCH] failed`, err)
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}
