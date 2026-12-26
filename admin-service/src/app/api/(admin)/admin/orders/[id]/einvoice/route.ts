import { NextRequest, NextResponse } from 'next/server'
import { EXPORT_PIN, EXPORT_STATE_CODE, isExportType, orderAddressJoinSql, orderAddressSql } from '@jeffi/gst'
import { INDIA_REGION, zonedToday } from '@jeffi/i18n'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne, queryMany } from '@/lib/shared/db'
import { loadInvoiceLines } from '@/lib/gst/returns'
import { generateIRN, cancelIRN, EInvoicePayload } from '@/lib/shipping/einvoice'
import { einvoiceLine, einvoiceTotals } from '@/lib/shipping/einvoice-sums'
import { orderSupplyParties } from '@/lib/shipping/buyer-state'
import { GstApiNotConnectedError } from '@/lib/shipping/gst-api-creds'
import { marketplaceRefusalFor } from '@/lib/marketplace/order-guard'
import { adminApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// Generated here rather than in document-service: each store's own e-invoice credentials are
// encrypted with the admin-side key, and a store without them must not use the platform's.

async function authorize(request: NextRequest): Promise<NextResponse | null> {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'orders:write')) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  return null
}

function failure(err: any): NextResponse {
  if (err instanceof GstApiNotConnectedError) return NextResponse.json({ error: err.message, code: 'not_connected' }, { status: 422 })
  return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const denied = await authorize(request)
    if (denied) return denied
    const mpRefusal = await marketplaceRefusalFor(id, 'einvoice')
    if (mpRefusal) return NextResponse.json({ error: mpRefusal }, { status: 409 })

    const order = await queryOne(
      `
      SELECT o.*,
        a.full_name, a.address_line1, a.address_line2, a.city, a.state, a.postal_code, a.country_code, a.phone AS address_phone,
        ${orderAddressSql('o', 'billing')} AS billing_address,
        o.export_shipping_bill_date::text AS export_shipping_bill_date,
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
    if (order.irn && order.irn_status === 'generated') {
      return NextResponse.json({ error: 'IRN already generated', irn: order.irn }, { status: 409 })
    }
    const abroad = isExportType(order.export_type) ? order.export_type : null
    // The portal has no type of supply for a sale at home to a buyer without one.
    if (!abroad && !order.buyer_gstin) return NextResponse.json({ error: await adminApi('einvoiceNeedsGstin') }, { status: 422 })

    const items = (await loadInvoiceLines(id)).map(einvoiceLine)

    const settingsRows = await queryMany("SELECT key, value FROM site_settings WHERE key LIKE 'business_%'", [])
    const s: Record<string, string> = {}
    for (const row of settingsRows) s[row.key] = row.value || ''

    // The invoice's own day, in India, as dd/mm/yyyy.
    const day = zonedToday(INDIA_REGION.timeZone, new Date(order.invoice_date || order.created_at))

    const amounts = (...columns: string[]) => columns.reduce((sum, c) => sum + (parseFloat(order[c]) || 0), 0)
    const { buyer, consignee, pos } = orderSupplyParties(order, s.business_state_code || '')
    const payload: EInvoicePayload = {
      invoiceNumber: order.invoice_number,
      invoiceDate: day.split('-').reverse().join('/'),
      supplyType: 'B2B',
      sellerGstin: s.business_gstin || '',
      sellerLegalName: s.business_legal_name || '',
      sellerAddress1: s.business_address || '',
      sellerCity: s.business_city || '',
      sellerStateCode: s.business_state_code || '33',
      sellerPincode: parseInt(s.business_pincode || '600001'),
      buyerGstin: order.buyer_gstin,
      buyerLegalName: buyer.name,
      buyerAddress1: buyer.line1,
      buyerCity: buyer.city,
      buyerStateCode: buyer.stateCode || '33',
      buyerPincode: parseInt(buyer.postalCode || '600001'),
      buyerPos: pos || '33',
      ...(consignee && !abroad
        ? {
            consignee: {
              legalName: consignee.name,
              address1: consignee.line1,
              city: consignee.city,
              pincode: parseInt(consignee.postalCode || '600001'),
              stateCode: consignee.stateCode || pos || '33',
            },
          }
        : {}),
      items,
      // An export's lines bear its delivery charge and discounts; at home they stand on the order alone.
      ...einvoiceTotals(items, {
        total: amounts('total_amount'),
        charges: abroad ? 0 : amounts('shipping_amount', 'cod_fee_amount'),
        discounts: abroad ? 0 : amounts('discount_amount', 'business_discount_amount'),
      }),
      // Abroad: a buyer without a GSTIN (URP), state and place of supply 96, PIN 999999.
      ...(abroad && {
        supplyType: abroad === 'lut' ? 'EXPWOP' : 'EXPWP',
        buyerGstin: '',
        buyerStateCode: EXPORT_STATE_CODE,
        buyerPos: EXPORT_STATE_CODE,
        buyerPincode: EXPORT_PIN,
        exported: {
          country: order.country_code,
          shippingBillNo: order.export_shipping_bill_no,
          shippingBillDate: order.export_shipping_bill_date?.split('-').reverse().join('/'),
          portCode: order.export_port_code,
          currency: order.foreign_currency,
        },
      }),
    }

    const result = await generateIRN(payload)

    await queryOne(
      `UPDATE orders SET
        irn = $1, irn_ack_no = $2, irn_ack_dt = $3,
        signed_qr = $4, irn_status = $5
       WHERE id = $6`,
      [result.irn, result.ackNo, new Date(), result.signedQRCode, result.status, id]
    )

    return NextResponse.json({
      success: true,
      irn: result.irn,
      ackNo: result.ackNo,
      ackDt: result.ackDt,
      status: result.status,
      configured: result.status === 'generated',
    })
  } catch (err: any) {
    return failure(err)
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const denied = await authorize(request)
    if (denied) return denied
    const mpRefusal = await marketplaceRefusalFor(id, 'einvoice')
    if (mpRefusal) return NextResponse.json({ error: mpRefusal }, { status: 409 })

    const order = await queryOne('SELECT irn, irn_status FROM orders WHERE id = $1', [id])
    if (!order) return NextResponse.json({ error: await adminApi('orderNotFound') }, { status: 404 })
    if (!order.irn) return NextResponse.json({ error: 'No IRN on this order' }, { status: 422 })
    if (order.irn_status === 'cancelled') return NextResponse.json({ error: 'IRN already cancelled' }, { status: 409 })

    const body = await request.json().catch(() => ({}))
    const reason: 1 | 2 | 3 | 4 = body.reason || 3
    const remark: string = body.remark || 'Order cancelled'

    if (!order.irn.startsWith('STUB-')) await cancelIRN(order.irn, reason, remark)

    await queryOne(`UPDATE orders SET irn_status = 'cancelled', irn_cancelled_at = NOW() WHERE id = $1`, [id])

    return NextResponse.json({ success: true })
  } catch (err: any) {
    return failure(err)
  }
}
