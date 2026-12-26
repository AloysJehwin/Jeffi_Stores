import { documentUrl, orderUrlById } from '../../lib/customer-links'
import { NextRequest, NextResponse } from '../../next'
import { authenticateAdmin } from '../../auth'
import { hasScope } from '../../lib/scopes'
import { queryOne, queryMany, query, withTransaction } from '@jeffi/tenancy'
import { halveTaxes, isInterStateSupply, quotationParties, taxOrderRows, writeOrderBilling } from '@jeffi/gst'
import {
  generateInvoiceNumber,
  getNextInvoiceSequence,
} from '../../lib/gst'
import { roundStoreLine, roundStoreMoney } from '../../lib/doc-region'
import { deductOrderStock, checkLineStock, InsufficientStockError } from '../../lib/inventory-deduct'
import { CUSTOM_UNIT_MAX, formatShortfall, type Shortfall } from '../../lib/invoice-line-items'
import { sendInvoiceFinalizedEmail } from '../../lib/mail'
import { mailOutcome } from '../../lib/mail-outcome'
import { invoiceReply } from '../../lib/reply-context'
import { enquiryWon } from '../../lib/enquiry'
import { sendBusinessInvoiceGeneratedEmail } from '../../lib/mail-business'
import { lineItemExGst } from '../../lib/pricing'
import { lineUnitJoinSql } from '../../lib/selling-unit'
import { getFeatureFlags, getBusinessValues } from '../../lib/site-controls'
import { findDigitalProductIds } from '../../lib/digital-guard'
import { amountMismatch, DryRun, isDryRun, qrPaymentOf, recordQrPayment, upiQrRefused } from '../../lib/qr-payment'
import { announceLock, assertHolder, closeLock, draftLockResponse, epochFrom, lockNewDraft } from '../../lib/draft-locks'
import { addressCountry, chargesGst, documentFinancialYear, getStoreRegion, lineGstRate } from '../../lib/store-region'


export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  try {
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'quotations:write'))
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

    const quotation = await queryOne<any>(
      `SELECT q.*, EXISTS(SELECT 1 FROM business_rfqs WHERE converted_quotation_id = q.id) AS from_rfq,
              (SELECT r.user_id FROM business_rfqs r WHERE r.converted_quotation_id = q.id LIMIT 1) AS rfq_user_id
       FROM quotations q WHERE q.id = $1`,
      [id]
    )
    if (!quotation) return NextResponse.json({ error: 'Quotation not found' }, { status: 404 })
    if (quotation.status !== 'final') {
      return NextResponse.json({ error: 'Only finalised quotations can be converted to an invoice' }, { status: 400 })
    }
    if (quotation.converted_order_id) {
      return NextResponse.json({ error: 'This quotation has already been converted to an invoice' }, { status: 409 })
    }

    const qItems = await queryMany<any>(`SELECT * FROM quotation_items WHERE quotation_id = $1 ORDER BY position`, [id])
    if (!qItems.length) {
      return NextResponse.json({ error: 'Quotation has no line items' }, { status: 400 })
    }
    // Custom lines carry their unit into order_items.buy_unit (varchar 10).
    const longUnit = qItems.find((i: any) => !i.product_id && String(i.unit || '').trim().length > CUSTOM_UNIT_MAX)
    if (longUnit) {
      return NextResponse.json(
        {
          error: `Custom item "${longUnit.description}" has unit "${longUnit.unit}" — shorten it to ${CUSTOM_UNIT_MAX} characters or less before converting`,
        },
        { status: 400 }
      )
    }

    const digitalIds = await findDigitalProductIds(qItems.map((i: any) => i.product_id).filter(Boolean))
    if (digitalIds.length)
      return NextResponse.json({ error: 'Digital products cannot be sold through this channel' }, { status: 400 })

    const body = await request.json().catch(() => ({}))
    const paymentMode: string = body.paymentMode || 'cash'
    const enableDelivery: boolean = !!body.enableDelivery
    const batchAssignments: { order_item_id: string; batch_id: string; qty: number }[] = Array.isArray(
      body.batch_assignments
    )
      ? body.batch_assignments
      : []
    const serialAssignments: { order_item_id: string; serial_number: string }[] = Array.isArray(body.serial_assignments)
      ? body.serial_assignments
      : []
    // UPI QR: a dry run when the QR is made, then the real convert once Razorpay confirmed the payment.
    const { qr, refused } = qrPaymentOf(request, body)
    if (refused) return refused
    const upiRefused = upiQrRefused(request, body, paymentMode)
    if (upiRefused) return upiRefused
    const dryRun = isDryRun(body)

    const isBuyerSame = quotation.buyer_same !== false
    const buyerState = isBuyerSame ? quotation.consignee_state : quotation.buyer_state || quotation.consignee_state
    const buyerGstin = isBuyerSame ? quotation.consignee_gstin : quotation.buyer_gstin || quotation.consignee_gstin
    const gstEnabled = (await getFeatureFlags()).gstEnabled
    // Under any regime but Indian GST the quoted rate is the price: every line's rate reads 0.
    const region = await getStoreRegion()
    // The invoice is in the quote's currency (as the order row below), its amounts at that currency's minor unit.
    const currency: string = quotation.currency || region.currency
    const money = (n: number) => roundStoreMoney(n, currency)
    // Basic-plan tenants have no inventory module (flag locked off). When off, skip
    // stock validation + deduction so the conversion is never blocked by unmanaged stock.
    const { inventoryValidationEnabled } = await getFeatureFlags()
    const sellerStateCode = (await getBusinessValues()).businessStateCode
    // A buyer apart from the consignee, when one was typed: billed at an address of its own.
    const parties = quotationParties(quotation)
    const apart = !!parties.billTo
    // Indian GST by supplyStateCode, as the quotation was; abroad the flag is worked out as before, by the buyer's state.
    const supply = region.isIndia ? parties : { shipTo: buyerState }
    const orderIsIgst = gstEnabled ? isInterStateSupply({ ...supply, store: sellerStateCode }) : false

    // When buyer_same=false the invoice is billed to the buyer, so use buyer contact details
    const customerName = isBuyerSame
      ? quotation.consignee_name || ''
      : quotation.buyer_name || quotation.consignee_name || ''
    const customerPhone = isBuyerSame
      ? quotation.consignee_phone || quotation.buyer_phone || null
      : quotation.buyer_phone || quotation.consignee_phone || null
    const customerEmail = isBuyerSame
      ? quotation.consignee_email || quotation.buyer_email || null
      : quotation.buyer_email || quotation.consignee_email || null

    // Fetch unit factor for every quotation item (needed to compute effectiveQty = qty × factor for count-dimension units)
    // Uses sold_unit_factor when pre-computed (RFQ→quotation path), otherwise buy_unit, else unit (RFQ-converted
    // items where buy_unit may be NULL), else the default, all in the line's set in force.
    const unitFactorRows = await queryMany<any>(
      `SELECT
         qi.id AS item_id,
         CASE
           WHEN qi.sold_unit_factor IS NOT NULL THEN qi.sold_unit_factor
           ELSE COALESCE(su.factor, 1)
         END::numeric AS factor,
         CASE
           WHEN qi.sold_unit_factor IS NOT NULL THEN 'count'
           ELSE COALESCE(su.dimension, 'count')
         END AS dimension
       FROM quotation_items qi
       ${lineUnitJoinSql('su', 'qi', ['qi.buy_unit', 'qi.unit'])}
       WHERE qi.quotation_id = $1`,
      [id]
    )
    const unitFactorMap = new Map<string, { factor: number; dimension: string }>(
      (unitFactorRows || []).map((r: any) => [r.item_id, { factor: parseFloat(r.factor) || 1, dimension: r.dimension }])
    )

    let subtotal = 0
    let totalTaxable = 0
    let totalCgst = 0
    let totalSgst = 0
    let totalIgst = 0

    const processedItems = qItems.map((item: any) => {
      const isCustom = !item.product_id
      const rawQty = parseFloat(item.quantity)
      const unitInfo = isCustom ? undefined : unitFactorMap.get(item.id)
      const factor = unitInfo?.factor ?? 1
      const isCountWithFactor = unitInfo?.dimension === 'count' && factor > 1
      // Quotation `rate` is ex-GST per BASE piece and its amount = qty × factor × rate,
      // so the invoice line is priced on baseQty too — quote total == invoice total.
      const baseQty = isCountWithFactor ? rawQty * factor : rawQty
      const rate = parseFloat(item.rate)
      const priced = lineItemExGst(baseQty, rate, parseFloat(item.discount_pct) || 0)
      // The line's own amount where its rate, kept to four places, can't give it back (a price agreed per unit): the quote's total is charged.
      const stored = parseFloat(item.amount)
      const exGstLineTotal = roundStoreLine(Math.abs(stored - priced) >= 0.0001 ? stored : priced, currency)
      const gstRate = gstEnabled && chargesGst(region) ? lineGstRate(item.gst_rate) : 0

      let cgst = 0,
        sgst = 0,
        igst = 0
      if (gstEnabled && gstRate > 0) {
        const lineTax = (exGstLineTotal * gstRate) / 100
        if (orderIsIgst) {
          igst = lineTax
        } else {
          cgst = lineTax / 2
          sgst = lineTax / 2
        }
      }
      const lineTax = cgst + sgst + igst
      const incGstLineTotal = exGstLineTotal + lineTax

      subtotal += exGstLineTotal
      totalTaxable += exGstLineTotal
      totalCgst += cgst
      totalSgst += sgst
      totalIgst += igst

      const discountPct = parseFloat(item.discount_pct) || 0
      const discountedRate = rate * (1 - discountPct / 100)
      const sellUnit = isCustom
        ? String(item.unit || 'PCS')
            .trim()
            .toUpperCase()
        : item.buy_unit || item.unit || null

      return {
        id: item.id,
        product_id: item.product_id || null,
        product_name: item.description,
        product_sku: '',
        variant_id: item.variant_id || null,
        sub_variant_id: item.sub_variant_id || null,
        variant_name: item.variant_name || null,
        sub_variant_name: item.sub_variant_name || null,
        hsn_code: item.hsn_code || null,
        gst_rate: gstRate,
        quantity: rawQty,
        base_qty: baseQty,
        sell_unit: sellUnit,
        unit_factor: isCountWithFactor ? factor : null,
        buy_unit: isCustom ? sellUnit : item.buy_unit || null,
        buy_mode: 'unit',
        // The invoice prints it as the rate including tax, so it carries the tax as unit_price does.
        mrp: gstEnabled ? money(rate * (1 + gstRate / 100)) : rate,
        discount_pct: discountPct,
        unit_price: gstEnabled ? money(discountedRate * (1 + gstRate / 100)) : money(discountedRate),
        total_price: money(incGstLineTotal),
        taxable_amount: money(exGstLineTotal),
        cgst_amount: 0, // both below
        sgst_amount: 0,
        igst_amount: money(igst),
        tax_amount: money(lineTax),
      }
    })

    const taxAmount = money(totalCgst + totalSgst + totalIgst)
    // Same formula as the quotation total (subtotal + unrounded tax, rounded once).
    const totalAmount = money(subtotal + totalCgst + totalSgst + totalIgst)
    // CGST and SGST as halves of the rounded tax: rounded each on its own, the two miss it by a paisa.
    halveTaxes(processedItems.map(i => i.tax_amount - i.igst_amount)).forEach((h, k) =>
      Object.assign(processedItems[k], { cgst_amount: h.cgst, sgst_amount: h.sgst })
    )
    const [half] = halveTaxes([taxAmount - money(totalIgst)])
    if (qr) {
      const mismatch = amountMismatch(totalAmount, qr)
      if (mismatch) return mismatch
    }
    // cash and bank_transfer are immediately paid; credit is unpaid; upi_qr only converts once paid
    const isPaid = paymentMode === 'cash' || paymentMode === 'bank_transfer' || !!qr
    const today = new Date().toISOString()

    const result = await withTransaction(async client => {
      const addrResult = await client.query(
        `INSERT INTO addresses (full_name, address_line1, address_line2, city, state, postal_code, phone, address_type, country, country_code)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'shipping', $8, $9)
         RETURNING id`,
        [
          quotation.consignee_name,
          quotation.consignee_addr1 || '',
          quotation.consignee_addr2 || null,
          quotation.consignee_city || '',
          quotation.consignee_state || '',
          quotation.consignee_pincode || '',
          quotation.consignee_phone || '',
          ...addressCountry(region),
        ]
      )
      const addressId = addrResult.rows[0].id

      // Flag ON ⇒ check store-product stock (base pieces); short ⇒ save as draft.
      // Custom lines (product_id NULL) never touch inventory.
      const shortfalls: Shortfall[] = inventoryValidationEnabled
        ? await checkLineStock(
            client,
            processedItems.map(i => ({ ...i, base_quantity: i.base_qty, sold_unit_factor: i.unit_factor })),
            { defaultUnitFallback: true }
          )
        : []
      const insufficientItems = shortfalls.map(formatShortfall)

      const saveAsDraft = insufficientItems.length > 0
      // A paid QR conversion can't become a draft.
      if (saveAsDraft && qr) throw new InsufficientStockError(`Not enough stock: ${insufficientItems.join('; ')}`, 'Not enough stock')
      // Short with delivery: the order waits at confirmed, as a shop order does, until its goods can leave.
      const orderStatus = saveAsDraft
        ? enableDelivery
          ? 'confirmed'
          : 'draft'
        : enableDelivery
          ? 'processing'
          : 'delivered'

      const orderResult = await client.query(
        `INSERT INTO orders (
          order_number, status, payment_status, payment_mode, source,
          customer_name, customer_phone, customer_email,
          buyer_gstin, is_igst,
          shipping_address_id,
          subtotal, tax_amount, taxable_amount,
          cgst_amount, sgst_amount, igst_amount, total_amount,
          needs_delivery, notes, currency, user_id
        ) VALUES (
          $1, $2, $3, $4, $5,
          $6, $7, $8, $9, $10, $11,
          $12, $13, $14, $15, $16, $17, $18,
          $19, $20, COALESCE((SELECT q.currency FROM quotations q WHERE q.id = $21), (SELECT public.store_currency())), $22
        ) RETURNING id, order_number`,
        [
          (quotation.from_rfq ? 'BUS-' : 'OFF-') + Date.now(),
          orderStatus,
          isPaid ? 'paid' : 'unpaid',
          paymentMode,
          quotation.from_rfq ? 'business' : 'offline',
          customerName,
          customerPhone,
          customerEmail,
          buyerGstin || null,
          orderIsIgst,
          addressId,
          // Its goods with their GST, as every order's subtotal; nothing added or taken off, that is the quote's total.
          totalAmount,
          taxAmount,
          money(totalTaxable),
          half.cgst,
          half.sgst,
          money(totalIgst),
          totalAmount,
          enableDelivery,
          `Converted from quotation ${quotation.quote_number}`,
          id,
          // The buyer's account, from the request the quotation answered: the order shows in their My Orders.
          quotation.rfq_user_id ?? null,
        ]
      )
      const newOrder = orderResult.rows[0]
      if (apart)
        await writeOrderBilling(client, newOrder.id, {
          name: customerName, phone: quotation.buyer_phone || '', line1: quotation.buyer_addr1, line2: quotation.buyer_addr2,
          city: quotation.buyer_city, state: quotation.buyer_state, postalCode: quotation.buyer_pincode,
        })

      let invoiceNumber: string | null = null
      if (!saveAsDraft) {
        const settingsResult = await client.query(`SELECT value FROM site_settings WHERE key = 'invoice_prefix'`)
        const prefix = settingsResult.rows[0]?.value || 'JS'
        const fy = documentFinancialYear(new Date(), region)
        const seq = await getNextInvoiceSequence(client, fy)
        invoiceNumber = generateInvoiceNumber(prefix, fy, seq)

        await client.query(`UPDATE orders SET invoice_number = $1, invoice_date = $2 WHERE id = $3`, [
          invoiceNumber,
          today,
          newOrder.id,
        ])
        await client.query(
          `INSERT INTO invoices (order_id, invoice_number, financial_year, sequence_number, currency)
           VALUES ($1, $2, $3, $4, (SELECT o.currency FROM orders o WHERE o.id = $1))`,
          [newOrder.id, invoiceNumber, fy, seq]
        )
      }

      // quotation_item_id → newly created order_item_id (for batch assignment linking)
      const itemIdMap = new Map<string, string>()

      for (const item of processedItems) {
        const oir = await client.query<{ id: string }>(
          `INSERT INTO order_items (
            order_id, product_id, product_name, product_sku, variant_id, sub_variant_id, variant_name, sub_variant_name,
            hsn_code, gst_rate, quantity, buy_unit, buy_mode, mrp, unit_price, total_price,
            taxable_amount, cgst_amount, sgst_amount, igst_amount, tax_amount,
            sold_unit, sold_unit_factor, base_quantity, discount_pct
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25)
          RETURNING id`,
          [
            newOrder.id,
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
            item.buy_unit || null,
            item.buy_mode || 'unit',
            item.mrp,
            item.unit_price,
            item.total_price,
            item.taxable_amount,
            item.cgst_amount,
            item.sgst_amount,
            item.igst_amount,
            item.tax_amount,
            item.sell_unit,
            item.unit_factor,
            item.base_qty,
            item.discount_pct,
          ]
        )
        if (item.id && oir.rows[0]?.id) itemIdMap.set(item.id, oir.rows[0].id)
      }
      const total = (await taxOrderRows(client, newOrder.id, region))?.total_amount ?? totalAmount

      if (!saveAsDraft && inventoryValidationEnabled) {
        // Assignments arrive keyed by quotation_item id (the picker preview runs before the
        // order exists); remap onto the freshly-inserted order_item ids so the shared helper
        // — which filters by order_item.id — matches them.
        const remappedBatches = batchAssignments.map(a => ({
          ...a,
          order_item_id: itemIdMap.get(a.order_item_id) ?? a.order_item_id,
        }))
        const remappedSerials = serialAssignments.map(a => ({
          ...a,
          order_item_id: itemIdMap.get(a.order_item_id) ?? a.order_item_id,
        }))

        await deductOrderStock(
          newOrder.id,
          {
            batchAssignments: remappedBatches,
            serialAssignments: remappedSerials,
            requireSerialAssignments: true,
            defaultUnitFallback: true,
          },
          client
        )
      }

      await client.query(`UPDATE quotations SET converted_order_id = $1, updated_at = NOW() WHERE id = $2`, [
        newOrder.id,
        id,
      ])
      if (orderStatus !== 'draft') await enquiryWon(client, newOrder.id)
      if (qr) await recordQrPayment(client, newOrder.id, qr)

      // Converting ends the quotation's lock; a draft invoice it leaves behind is the converter's.
      const quoteLock = await assertHolder(client, admin, 'quotation', id, { epoch: epochFrom(request) })
      await closeLock(client, admin, 'quotation', id, 'converted')

      if (dryRun) throw new DryRun({ totalAmount: total, savedAsDraft: saveAsDraft, insufficientItems, insufficientDetails: shortfalls })
      return {
        id: newOrder.id,
        order_number: newOrder.order_number,
        invoice_number: invoiceNumber,
        saveAsDraft,
        insufficientItems,
        shortfalls,
        quoteLock,
        invoiceDraft: orderStatus === 'draft',
        total,
      }
    })
    await announceLock(admin, 'quotation', id, result.quoteLock)
    if (result.invoiceDraft) await lockNewDraft(admin, 'invoice', result.id)

    // The invoice stands either way; the answer says whether its mail went.
    const issued = result.invoice_number
    const mail =
      !result.saveAsDraft && issued && customerEmail
        ? await mailOutcome(async () => {
            // Fetch the view_token so the invoice link is correct.
            // The store's invoice host serves /<token> (invoice-{slug}. on a tenant). Without a token,
            // the order's own page on the customer's portal.
            const orderRow = await queryOne<{ view_token: string }>(`SELECT view_token FROM orders WHERE id = $1`, [
              result.id,
            ])
            const invoiceViewUrl = orderRow?.view_token
              ? await documentUrl('invoice', orderRow.view_token)
              : await orderUrlById(result.id)

            // B2B (came from an RFQ) → business-specific email; regular → standard invoice email.
            // Never send both — the customer would receive two identical emails.
            const reply = await invoiceReply(result.id)
            return quotation.from_rfq
              ? sendBusinessInvoiceGeneratedEmail(
                  customerEmail,
                  customerName,
                  issued,
                  result.order_number,
                  result.total,
                  invoiceViewUrl,
                  reply,
                  { paid: isPaid }
                )
              : sendInvoiceFinalizedEmail(
                  customerEmail,
                  customerName,
                  issued,
                  result.total,
                  result.order_number,
                  invoiceViewUrl,
                  reply,
                  { paid: isPaid }
                )
          })
        : null

    return NextResponse.json({
      success: true,
      orderId: result.id,
      orderNumber: result.order_number,
      invoiceNumber: result.invoice_number,
      invoiceUrl: result.invoice_number ? `/api/orders/${result.id}/invoice` : null,
      savedAsDraft: result.saveAsDraft,
      insufficientItems: result.insufficientItems,
      insufficientDetails: result.shortfalls,
      totalAmount: result.total,
      needsDelivery: enableDelivery && !result.saveAsDraft,
      ...mail,
    })
  } catch (err: any) {
    if (err instanceof DryRun) return NextResponse.json({ dryRun: true, ...err.result })
    const locked = draftLockResponse(err)
    if (locked) return locked
    if (err instanceof InsufficientStockError)
      return NextResponse.json({ error: err.message, code: err.code }, { status: 409 })
    console.error(`[quotations/${id}/convert-to-invoice] failed`, err)
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}
