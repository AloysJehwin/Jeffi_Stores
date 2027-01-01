import { randomUUID } from 'node:crypto'
import { NextRequest, NextResponse } from '../../next'
import { authenticateAdmin } from '../../auth'
import { hasScope } from '../../lib/scopes'
import { withTransaction, queryMany } from '@jeffi/tenancy'
import { taxPaperRows } from '@jeffi/gst'
import {
  calculateGST,
  generateInvoiceNumber,
  getNextInvoiceSequence,
} from '../../lib/gst'
import { roundStoreMoney } from '../../lib/doc-region'
import { entryNumber, storeInvoiceNumber } from '../../lib/numbering'
import { getFeatureFlags } from '../../lib/site-controls'
import { chargesGst, documentFinancialYear, getStoreRegion, lineGstRate } from '../../lib/store-region'
import { findDigitalProductIds } from '../../lib/digital-guard'
import { lineItemFromMrpIncl, lineItemExGst } from '../../lib/pricing'
import { deductStockForLines, InsufficientStockError, type LineItem } from '../../lib/inventory-deduct'
import { invoiceLineSchema } from '../../lib/invoice-line-items'
import { unitDefaultOrderSql, unitScopeSql } from '@jeffi/api-contracts'
import { ownCostSql } from '@jeffi/api-contracts/src/made-by-us'
import { announceLock, assertHolder, closeLock, draftLockResponse } from '../../lib/draft-locks'
import { amountMismatch, DryRun, isDryRun, qrPaymentOf, upiQrRefused } from '../../lib/qr-payment'
import { z } from 'zod'
import { parseBody } from '../../lib/validate'


const VALID_PAYMENT_MODES = ['cash', 'upi', 'upi_qr']
// Abroad: cash, or card on the shop's own terminal (we don't process it); UPI and its QR are India's.
const ABROAD_PAYMENT_MODES = ['cash', 'card']

const cashSaleSchema = z.object({
  items: z.array(invoiceLineSchema).min(1, 'Add at least one line item'),
  paymentMode: z.string().nullish(),
  notes: z.string().nullish(),
  // Completing a held bill: it is removed in the sale transaction, so it can't be completed twice.
  draft_id: z.guid().nullish(),
})

class HeldBillGoneError extends Error {}

export async function POST(request: NextRequest) {
  try {
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'invoices:write'))
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

    const body = await request.json()

    const batchAssignments: { order_item_id: string; batch_id: string; qty: number }[] = Array.isArray(
      body?.batch_assignments
    )
      ? body.batch_assignments
      : []
    const serialAssignments: { order_item_id: string; serial_number: string }[] = Array.isArray(
      body?.serial_assignments
    )
      ? body.serial_assignments
      : []

    const parsed = parseBody(cashSaleSchema, body, 'POST /api/admin/invoices/cash-sale')
    if (!parsed.ok) return parsed.response

    const { paymentMode: rawPaymentMode, notes, items, draft_id: draftId } = parsed.data
    const paymentMode = rawPaymentMode ?? 'cash'
    const region = await getStoreRegion()

    if (!(region.isIndia ? VALID_PAYMENT_MODES : ABROAD_PAYMENT_MODES).includes(paymentMode)) {
      return NextResponse.json({ error: 'Invalid payment mode for cash sale' }, { status: 400 })
    }
    // UPI QR: a dry run when the QR is made, then the real sale once Razorpay confirmed the payment.
    const { qr, refused } = qrPaymentOf(request, body)
    if (refused) return refused
    const upiRefused = upiQrRefused(request, body, paymentMode)
    if (upiRefused) return upiRefused
    const dryRun = isDryRun(body)

    const digitalIds = await findDigitalProductIds(items.map(i => i.product_id).filter((v): v is string => !!v))
    if (digitalIds.length)
      return NextResponse.json({ error: 'Digital products cannot be sold through this channel' }, { status: 400 })

    const orderIsIgst = false

    // Unit factor per product line: buy_unit in the line's set in force ('unit' or blank → its default).
    const productLines = items.map((it: any, idx: number) => ({ it, idx })).filter(({ it }: any) => it.product_id)
    type UnitInfo = { factor: number; dimension: string }
    const unitInfoAt = new Map<number, UnitInfo>()
    if (productLines.length) {
      const unitRows = await queryMany<any>(
        `SELECT inp.idx, su.factor::numeric AS factor, su.dimension
         FROM (VALUES ${productLines.map((_: any, i: number) => `($${i * 5 + 1}::int, $${i * 5 + 2}::uuid, $${i * 5 + 3}::uuid, $${i * 5 + 4}::uuid, $${i * 5 + 5}::text)`).join(',')})
           AS inp(idx, product_id, variant_id, sub_variant_id, buy_unit)
         JOIN LATERAL (
           SELECT pu.factor, pu.dimension FROM product_units pu
            WHERE ${unitScopeSql('pu', 'inp.product_id', 'inp.variant_id', 'inp.sub_variant_id')}
              AND (lower(pu.unit) = lower(inp.buy_unit) OR lower(COALESCE(inp.buy_unit, '')) IN ('', 'unit'))
            ORDER BY ${unitDefaultOrderSql('pu')} LIMIT 1) su ON TRUE`,
        productLines.flatMap(({ it, idx }: any) => [idx, it.product_id, it.variant_id || null, it.sub_variant_id || null, it.buy_unit || null])
      )
      for (const r of unitRows || []) {
        unitInfoAt.set(Number(r.idx), { factor: parseFloat(r.factor) || 1, dimension: r.dimension || 'count' })
      }
    }

    let subtotal = 0
    let totalTaxable = 0
    let totalCgst = 0
    let totalSgst = 0
    let totalIgst = 0

    // GST off ⇒ charge the ex-GST equivalent of the admin-entered incl price and
    // write zero tax columns. GST on ⇒ existing MRP-incl behaviour.
    const { gstEnabled, inventoryValidationEnabled } = await getFeatureFlags()
    // Amounts at the store currency's minor unit, as the sale is stored in it (whole yen in JPY).
    const money = (n: number) => roundStoreMoney(n, region.currency)

    const processedItems = items.map((item: any, idx: number) => {
      const unitPrice = parseFloat(item.unit_price) || 0
      const rawQty = parseFloat(item.quantity) || 0
      const discPct = parseFloat(item.discount_pct || '0') || 0
      // Under any regime but Indian GST the typed price is the price: every line's rate reads 0.
      const gstRate = chargesGst(region) ? lineGstRate(item.gst_rate) : 0
      const unitInfo = item.product_id ? unitInfoAt.get(idx) : undefined
      const unitCode = item.product_id ? item.buy_unit || null : (item.buy_unit || item.unit || 'PCS').toUpperCase()
      const effectiveQty = unitInfo?.dimension === 'count' && unitInfo.factor > 1 ? rawQty * unitInfo.factor : rawQty

      if (!gstEnabled) {
        // Strip GST out of the entered incl price, apply discount, no tax added.
        const exUnit = gstRate > 0 ? unitPrice / (1 + gstRate / 100) : unitPrice
        const lineTotal = money(lineItemExGst(effectiveQty, exUnit, discPct))
        subtotal += lineTotal
        const mrpLineTotal = money(effectiveQty * unitPrice)
        const discountAmount = discPct > 0 ? money(mrpLineTotal - lineTotal) : 0
        return {
          product_id: item.product_id || null,
          product_name: item.product_name || '',
          product_sku: item.product_sku || '',
          variant_id: item.variant_id || null,
          sub_variant_id: item.sub_variant_id || null,
          variant_name: item.variant_name || null,
          sub_variant_name: item.sub_variant_name || null,
          hsn_code: item.hsn_code || null,
          gst_rate: 0,
          quantity: rawQty,
          pieces: effectiveQty,
          buy_unit: unitCode,
          buy_mode: item.buy_mode || 'unit',
          unit_price: unitPrice,
          total_price: lineTotal,
          discount_amount: discountAmount,
          taxable_amount: 0,
          cgst_amount: 0,
          sgst_amount: 0,
          igst_amount: 0,
          tax_amount: 0,
          temp_id: item.temp_id || null,
        }
      }

      const lineTotal = money(lineItemFromMrpIncl(effectiveQty, unitPrice, discPct, gstRate))
      const gst = calculateGST(lineTotal, gstRate, orderIsIgst)

      subtotal += lineTotal
      totalTaxable += gst.taxableAmount
      totalCgst += gst.cgst
      totalSgst += gst.sgst
      totalIgst += gst.igst

      const mrpLineTotal = money(effectiveQty * unitPrice)
      const discountAmount = discPct > 0 ? money(mrpLineTotal - lineTotal) : 0

      return {
        product_id: item.product_id || null,
        product_name: item.product_name || '',
        product_sku: item.product_sku || '',
        variant_id: item.variant_id || null,
        sub_variant_id: item.sub_variant_id || null,
        variant_name: item.variant_name || null,
        hsn_code: item.hsn_code || null,
        gst_rate: gstRate,
        quantity: rawQty,
        pieces: effectiveQty,
        buy_unit: unitCode,
        buy_mode: item.buy_mode || 'unit',
        unit_price: unitPrice,
        total_price: lineTotal,
        discount_amount: discountAmount,
        taxable_amount: money(gst.taxableAmount),
        cgst_amount: money(gst.cgst),
        sgst_amount: money(gst.sgst),
        igst_amount: money(gst.igst),
        tax_amount: money(gst.cgst + gst.sgst + gst.igst),
        temp_id: item.temp_id || null,
      }
    })

    const taxAmount = money(totalCgst + totalSgst + totalIgst)
    const totalAmount = money(subtotal)
    if (qr) {
      const mismatch = amountMismatch(totalAmount, qr)
      if (mismatch) return mismatch
    }

    // The store's format, if it set one (Site Controls › Numbers); drawn before the bill's transaction.
    const saleNumber = await entryNumber('cash_sale', { payment: paymentMode === 'credit' ? 'credit' : 'prepaid', items: items.length }, () =>
      `CS-${Date.now()}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`)

    let lockRes: Awaited<ReturnType<typeof assertHolder>> = null
    const result = await withTransaction(async client => {
      if (draftId) {
        lockRes = await assertHolder(client, admin, 'cash_sale', draftId)
        const gone = await client.query(`DELETE FROM cash_sale_drafts WHERE id = $1`, [draftId])
        if (!gone.rowCount) throw new HeldBillGoneError('This bill was already completed or discarded')
        await closeLock(client, admin, 'cash_sale', draftId, 'finalized')
      }
      let invoiceNumber: string | null = null
      let fy: string | null = null
      let seq: number | null = null

      // Number every cash sale regardless of GST — GST-off is just a tax-free invoice,
      // but it must still be numbered so it shows on the invoice list.
      {
        const settingsResult = await client.query(`SELECT value FROM site_settings WHERE key = 'invoice_prefix'`)
        const prefix = settingsResult.rows[0]?.value || 'JS'
        fy = documentFinancialYear(new Date(), region)
        seq = await getNextInvoiceSequence(client, fy)
        invoiceNumber = await storeInvoiceNumber(client, prefix, fy, seq, () => generateInvoiceNumber(prefix, fy, seq))
      }

      const saleResult = await client.query(
        `INSERT INTO cash_sales (
          sale_number, invoice_number, invoice_date, financial_year, sequence_number,
          customer_name, payment_mode, payment_status,
          subtotal, tax_amount, total_amount,
          taxable_amount, cgst_amount, sgst_amount, igst_amount, is_igst,
          notes, currency
        ) VALUES (
          $1, $2, now(), $3, $4,
          'Walk-in Customer', $5, 'paid',
          $6, $7, $8,
          $9, $10, $11, $12, false,
          $13, (SELECT public.store_currency())
        ) RETURNING id, sale_number`,
        [
          saleNumber,
          invoiceNumber,
          fy,
          seq,
          paymentMode,
          subtotal,
          taxAmount,
          totalAmount,
          money(totalTaxable),
          money(totalCgst),
          money(totalSgst),
          money(totalIgst),
          notes || null,
        ]
      )
      const saleId = saleResult.rows[0].id
      if (qr) await client.query(`UPDATE cash_sales SET razorpay_payment_id = $2 WHERE id = $1`, [saleId, qr.razorpayPaymentId])

      if (invoiceNumber && fy && seq !== null) {
        await client.query(
          `INSERT INTO invoices (order_id, sale_id, invoice_number, financial_year, sequence_number, currency)
           VALUES (NULL, $1, $2, $3, $4, (SELECT cs.currency FROM cash_sales cs WHERE cs.id = $1))`,
          [saleId, invoiceNumber, fy, seq]
        )
      }

      // A sale has no order_items: stock is taken for its own rows. The ids the screen gave its lines (temp_id), which
      // the batch and serial assignments name, become those rows' ids.
      const lines: LineItem[] = []
      const rowIds = new Map<string, string>()
      for (const item of processedItems) {
        const id = randomUUID()
        await client.query(
          `INSERT INTO cash_sale_items (
            sale_id, product_id, product_name, product_sku, variant_id, sub_variant_id, variant_name, sub_variant_name,
            hsn_code, gst_rate, quantity, buy_unit, buy_mode, unit_price, discount_amount, tax_amount,
            total_price, taxable_amount, cgst_amount, sgst_amount, igst_amount, cost_amount, id
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,
            (SELECT ${ownCostSql('NULLIF(COALESCE(pv.cost_price, p.cost_price, 0), 0)', { sub: '$6::uuid' })} * $22::numeric
               FROM products p LEFT JOIN product_variants pv ON pv.id = $5::uuid WHERE p.id = $2::uuid), $23)`,
          [
            saleId,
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
            item.unit_price,
            item.discount_amount,
            item.tax_amount,
            item.total_price,
            item.taxable_amount,
            item.cgst_amount,
            item.sgst_amount,
            item.igst_amount,
            item.pieces,
            id,
          ]
        )
        if (item.temp_id) rowIds.set(item.temp_id, id)
        if (!item.product_id) continue
        lines.push({
          id,
          product_id: item.product_id,
          variant_id: item.variant_id,
          sub_variant_id: item.sub_variant_id,
          product_name: item.product_name,
          variant_name: item.variant_name,
          quantity: item.quantity,
          buy_unit: item.buy_unit,
        })
      }
      const ofRow = <T extends { order_item_id: string }>(a: T): T => ({ ...a, order_item_id: rowIds.get(a.order_item_id) ?? a.order_item_id })

      const taxed = await taxPaperRows(client, 'cash_sales', saleId, region)
      const total = taxed?.total_amount ?? totalAmount

      // The sale id is recorded on the ledger and product_serials.order_id.
      // Flag OFF ⇒ no inventory module: record the sale without touching stock.
      if (inventoryValidationEnabled) {
        await deductStockForLines(client, saleId, lines, {
          batchAssignments: batchAssignments.map(ofRow),
          serialAssignments: serialAssignments.map(ofRow),
          requireSerialAssignments: true,
          defaultUnitFallback: true,
        })
      }

      if (dryRun) throw new DryRun({ totalAmount: total })
      return { invoiceNumber, saleId, saleNumber, total, taxed }
    })
    if (draftId) await announceLock(admin, 'cash_sale', draftId, lockRes)

    return NextResponse.json({
      success: true,
      invoiceNumber: result.invoiceNumber,
      saleId: result.saleId,
      saleNumber: result.saleNumber,
      totalAmount: result.total,
      // As saved for the paper: each line after its discount, and the tax (GST in India, the store's rates elsewhere).
      lineTotals: processedItems.map((it: any) => it.total_price),
      taxAmount: result.taxed?.tax_amount ?? taxAmount,
      taxLines: result.taxed?.tax_lines ?? null,
      pricesIncludeTax: result.taxed?.prices_include_tax ?? null,
      invoiceUrl: `/api/admin/cash-sale/${result.saleId}/receipt`,
    })
  } catch (err: any) {
    if (err instanceof DryRun) return NextResponse.json({ dryRun: true, ...err.result })
    if (err instanceof InsufficientStockError)
      return NextResponse.json({ error: err.message, code: err.code }, { status: 409 })
    if (err instanceof HeldBillGoneError) return NextResponse.json({ error: err.message }, { status: 409 })
    const locked = draftLockResponse(err)
    if (locked) return locked
    console.error('[admin/invoices/cash-sale] failed', err)
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}
