import { NextRequest, NextResponse } from 'next/server'
import { orderAddressJoinSql, orderAddressSql } from '@jeffi/gst'
import { z } from 'zod'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne, queryMany } from '@/lib/shared/db'
import { generateEWayBill, EWayBillPayload } from '@/lib/shipping/ewaybill'
import { orderSupplyParties } from '@/lib/shipping/buyer-state'
import { GstApiNotConnectedError } from '@/lib/shipping/gst-api-creds'
import { parseBody } from '@/lib/shared/validate'
import { marketplaceRefusalFor } from '@/lib/marketplace/order-guard'
import { adminApi } from '@/lib/i18n/api-text'

const Schema = z
  .object({
    transporterName: z.string().nullish(),
    transporterId: z.string().nullish(),
    transMode: z.string().nullish(),
    transDistance: z.number().nullish(),
    vehicleNo: z.string().nullish(),
  })
  .optional()

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'orders:write'))
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
    const mpRefusal = await marketplaceRefusalFor(id, 'ewaybill')
    if (mpRefusal) return NextResponse.json({ error: mpRefusal }, { status: 409 })

    const order = await queryOne(
      `
      SELECT o.*,
        a.full_name, a.address_line1, a.address_line2, a.city, a.state, a.postal_code, a.phone AS address_phone,
        ${orderAddressSql('o', 'billing')} AS billing_address,
        i.invoice_number
      FROM orders o
      ${orderAddressJoinSql('a', 'o')}
      LEFT JOIN invoices i ON i.order_id = o.id
      WHERE o.id = $1
    `,
      [id]
    )

    if (!order) return NextResponse.json({ error: await adminApi('orderNotFound') }, { status: 404 })
    if (!order.invoice_number) return NextResponse.json({ error: await adminApi('invoiceNotGeneratedYet') }, { status: 422 })
    if (order.eway_bill_no) {
      return NextResponse.json({ error: 'E-way bill already generated', ewbNo: order.eway_bill_no }, { status: 409 })
    }

    const items = await queryMany('SELECT * FROM order_items WHERE order_id = $1 ORDER BY created_at, id', [id])

    const settingsRows = await queryMany("SELECT key, value FROM site_settings WHERE key LIKE 'business_%'", [])
    const s: Record<string, string> = {}
    for (const row of settingsRows) s[row.key] = row.value || ''

    const rawBody = await request.json().catch(() => ({}))
    const parsedBody = parseBody(Schema, rawBody)
    if (!parsedBody.ok) return parsedBody.response
    const body = parsedBody.data ?? {}

    const invoiceDate = new Date(order.invoice_date || order.created_at)
    const dd = String(invoiceDate.getDate()).padStart(2, '0')
    const mm = String(invoiceDate.getMonth() + 1).padStart(2, '0')
    const yyyy = invoiceDate.getFullYear()

    // Billed apart: to* names the buyer and the place of supply, the address is where the goods go (bill to - ship to).
    const { buyer, consignee, pos } = orderSupplyParties(order, s.business_state_code || '')
    const goesTo = consignee ?? buyer
    const payload: EWayBillPayload = {
      supplyType: 'O',
      subSupplyType: '1',
      docType: 'INV',
      docNo: order.invoice_number,
      docDate: `${dd}/${mm}/${yyyy}`,
      fromGstin: s.business_gstin || '',
      fromTrdName: s.business_trade_name || s.business_legal_name || '',
      fromAddr1: s.business_address || '',
      fromPlace: s.business_city || '',
      fromPincode: parseInt(s.business_pincode || '600001'),
      fromStateCode: parseInt(s.business_state_code || '33'),
      toGstin: order.buyer_gstin || 'URP',
      toTrdName: buyer.name,
      toAddr1: goesTo.line1,
      toPlace: goesTo.city,
      toPincode: parseInt(goesTo.postalCode || '600001'),
      toStateCode: parseInt((consignee ? pos : goesTo.stateCode) || '33'),
      ...(consignee ? { transactionType: 2 as const, actToStateCode: parseInt(consignee.stateCode || pos || '33') } : {}),
      totalValue: parseFloat(order.total_amount),
      cgstValue: parseFloat(order.cgst_amount || '0'),
      sgstValue: parseFloat(order.sgst_amount || '0'),
      igstValue: parseFloat(order.igst_amount || '0'),
      cessValue: 0,
      transporterName: body.transporterName || '',
      transporterId: body.transporterId || '',
      transMode: (body.transMode || '1') as '1' | '2' | '3' | '4',
      transDistance: body.transDistance || 1,
      vehicleNo: body.vehicleNo || order.awb_number || '',
      vehicleType: 'R',
      items: items.map((item: any) => ({
        productName: item.product_name,
        productDesc: item.product_name,
        hsnCode: item.hsn_code || '9999',
        quantity: item.quantity,
        qtyUnit: 'NOS',
        taxableAmount: parseFloat(item.taxable_amount || item.total_price),
        sgstRate: order.is_igst ? 0 : parseFloat(item.gst_rate || '18') / 2,
        cgstRate: order.is_igst ? 0 : parseFloat(item.gst_rate || '18') / 2,
        igstRate: order.is_igst ? parseFloat(item.gst_rate || '18') : 0,
        cessRate: 0,
      })),
    }

    const result = await generateEWayBill(payload)

    await queryOne(
      `UPDATE orders SET eway_bill_no = $1, eway_bill_date = NOW(), eway_bill_valid_upto = $2 WHERE id = $3`,
      [result.ewbNo, result.ewbValidTill ? new Date(result.ewbValidTill) : null, id]
    )

    return NextResponse.json({
      success: true,
      ewbNo: result.ewbNo,
      ewbDt: result.ewbDt,
      ewbValidTill: result.ewbValidTill,
      status: result.status,
      configured: result.status === 'generated',
    })
  } catch (err: any) {
    if (err instanceof GstApiNotConnectedError) return NextResponse.json({ error: err.message, code: 'not_connected' }, { status: 422 })
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}
