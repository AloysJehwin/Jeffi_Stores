import { NextRequest, NextResponse } from 'next/server'
import { EXPORT_PIN, EXPORT_STATE_CODE, isExportType, orderAddressJoinSql, orderAddressSql, round2 } from '@jeffi/gst'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne, queryMany } from '@/lib/shared/db'
import { generateIRN, cancelIRN, EInvoicePayload, EInvoiceItem } from '@/lib/shipping/einvoice'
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

const paise = (amount: unknown) => Math.round(Number(amount || 0) * 100)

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

    const items = await queryMany('SELECT * FROM order_items WHERE order_id = $1 ORDER BY created_at, id', [id])

    const settingsRows = await queryMany("SELECT key, value FROM site_settings WHERE key LIKE 'business_%'", [])
    const s: Record<string, string> = {}
    for (const row of settingsRows) s[row.key] = row.value || ''

    const invoiceDate = new Date(order.invoice_date || order.created_at)
    const dd = String(invoiceDate.getDate()).padStart(2, '0')
    const mm = String(invoiceDate.getMonth() + 1).padStart(2, '0')
    const yyyy = invoiceDate.getFullYear()

    const abroad = isExportType(order.export_type) ? order.export_type : null
    const einvoiceItems: EInvoiceItem[] = items.map((item: any, idx: number) => {
      const taxable = parseFloat(item.taxable_amount || '0')
      // The portal refuses a line whose CGST and SGST differ (its error 2227); on ours they can be a paisa apart.
      const half = Math.round((paise(item.cgst_amount) + paise(item.sgst_amount)) / 2) / 100
      const igst = parseFloat(item.igst_amount || '0')
      return {
        slNo: String(idx + 1),
        productDesc: item.product_name,
        // Digital lines are supplies of services; hsn_code carries their SAC.
        isService: (item.is_digital ? 'Y' : 'N') as 'Y' | 'N',
        hsnCode: item.hsn_code || '9999',
        qty: item.quantity,
        unit: item.is_digital ? 'OTH' : 'NOS',
        // An export's lines bear the delivery charge: their gross amount is their taxable value, as the portal adds up.
        unitPrice: abroad ? Math.round((taxable / Number(item.quantity)) * 1000) / 1000 : parseFloat(item.unit_price),
        totalAmount: abroad ? taxable : parseFloat(item.total_price),
        assAmt: taxable,
        gstRate: parseFloat(item.gst_rate ?? '18'),
        igstAmt: igst,
        cgstAmt: half,
        sgstAmt: half,
        totalItemVal: round2(taxable + 2 * half + igst),
      }
    })
    const halves = round2(einvoiceItems.reduce((sum, i) => sum + i.cgstAmt, 0))

    const { buyer, consignee, pos } = orderSupplyParties(order, s.business_state_code || '')
    const payload: EInvoicePayload = {
      invoiceNumber: order.invoice_number,
      invoiceDate: `${dd}/${mm}/${yyyy}`,
      supplyType: order.buyer_gstin ? 'B2B' : 'B2C',
      sellerGstin: s.business_gstin || '',
      sellerLegalName: s.business_legal_name || '',
      sellerAddress1: s.business_address || '',
      sellerCity: s.business_city || '',
      sellerStateCode: s.business_state_code || '33',
      sellerPincode: parseInt(s.business_pincode || '600001'),
      buyerGstin: order.buyer_gstin || '',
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
      items: einvoiceItems,
      assVal: parseFloat(order.taxable_amount || '0'),
      cgstVal: halves,
      sgstVal: halves,
      igstVal: parseFloat(order.igst_amount || '0'),
      totalInvVal: parseFloat(order.total_amount),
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
