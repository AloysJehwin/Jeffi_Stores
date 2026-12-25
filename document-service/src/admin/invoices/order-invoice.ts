import { NextRequest, NextResponse } from '../../next'
import { queryOne, queryMany, query } from '@jeffi/tenancy'
import { authenticateAnyUser as authenticateUser, authenticateAdmin } from '../../auth'
import { hasScope } from '../../lib/scopes'
import {
  generateInvoicePDF,
  InvoiceBusinessSettings,
  InvoiceOrder,
  InvoiceOrderItem,
  InvoiceBuyerAddress,
} from '../../lib/invoice-pdf'
import { generateReceiptPDF, ReceiptBusinessSettings, ReceiptOrder, ReceiptItem } from '../../lib/receipt-pdf'
import { uploadInvoicePDF, presignStoredUrl } from '@jeffi/tenancy'
import { documentFinancialYear, getStoreRegion } from '../../lib/store-region'
import { generateOrderInvoice } from '../../lib/invoice'
import { ajioInvoiceSql } from '../../lib/marketplace-guard'
import { localeColumns } from '../../lib/doc-text'
import { inDocumentLanguage } from '../../lib/item-names'
import { loadAddonRows, withAddonLines } from '../../lib/invoice-addons'
import { invoiceDispatch } from '../../lib/invoice-dispatch'
import { businessBuyer } from '../../lib/business-buyer'
import { correctedAt, correctedAtSql } from '../../lib/invoice-correction'

const ajioHeld = (number: string) => `Invoice ${number} is AJIO's, so there is no PDF of it here. Download it from AJIO Seller Central.`

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const userAuth = await authenticateUser(request)
    const adminAuth = await authenticateAdmin(request)

    if (!userAuth && !adminAuth) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    // Opened from Orders (and bulk order documents) as well as from Invoices and Drive.
    if (adminAuth && !hasScope(adminAuth.role, adminAuth.scopes, 'orders:read') && !hasScope(adminAuth.role, adminAuth.scopes, 'invoices:read')) {
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
    }

    const orderId = id

    const order = await queryOne(
      `SELECT o.*,
        COALESCE((o.shipping_address_snapshot->>'full_name'), a.full_name) AS full_name,
        COALESCE((o.shipping_address_snapshot->>'address_line1'), a.address_line1) AS address_line1,
        COALESCE((o.shipping_address_snapshot->>'address_line2'), a.address_line2) AS address_line2,
        COALESCE((o.shipping_address_snapshot->>'city'), a.city) AS city,
        COALESCE((o.shipping_address_snapshot->>'state'), a.state) AS state,
        COALESCE((o.shipping_address_snapshot->>'postal_code'), a.postal_code) AS postal_code,
        COALESCE((o.shipping_address_snapshot->>'country_code'), a.country_code) AS country_code,
        COALESCE((o.shipping_address_snapshot->>'phone'), a.phone) AS address_phone,
        ${localeColumns('users.id = o.user_id')}, ${correctedAtSql('o')} AS corrected_at
       FROM orders o
       LEFT JOIN addresses a ON o.shipping_address_id = a.id
       WHERE o.id = $1`,
      [orderId]
    )

    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 })
    }

    if (userAuth && !adminAuth && order.user_id !== userAuth.userId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    if (!order.invoice_number) {
      return NextResponse.json({ error: 'Invoice not available for this order' }, { status: 404 })
    }

    const invoiceRecord = await queryOne('SELECT pdf_url FROM invoices WHERE order_id = $1', [orderId])
    // AJIO's number sits on the order alone (ours also get an invoices row): that document isn't ours to render.
    if (order.source === 'ajio' && !invoiceRecord) {
      return NextResponse.json({ error: ajioHeld(order.invoice_number) }, { status: 404 })
    }

    const isVoided = order.status === 'cancelled' || order.status === 'returned'
    if (invoiceRecord?.pdf_url && !isVoided) {
      return NextResponse.redirect(await presignStoredUrl(invoiceRecord.pdf_url))
    }

    const orderItems = await queryMany('SELECT * FROM order_items WHERE order_id = $1 ORDER BY created_at', [orderId])

    const settingsRows = await queryMany(
      "SELECT key, value FROM site_settings WHERE key LIKE 'business_%' OR key LIKE 'bank_%' OR key = 'invoice_prefix'",
      []
    )
    const settings: Record<string, string> = {}
    for (const row of settingsRows || []) {
      settings[row.key] = row.value || ''
    }

    const business: InvoiceBusinessSettings = {
      gstin: settings.business_gstin || '',
      legalName: settings.business_legal_name || '',
      tradeName: settings.business_trade_name || '',
      address: settings.business_address || '',
      state: settings.business_state || '',
      stateCode: settings.business_state_code || '',
      phone: settings.business_phone || '',
      email: settings.business_email || '',
      bankName: settings.bank_name || '',
      bankAccount: settings.bank_account || '',
      bankIfsc: settings.bank_ifsc || '',
      bankBranch: settings.bank_branch || '',
      holderName: settings.bank_holder_name || '',
      sealUrl: settings.business_seal_url || '',
      city: settings.business_city || '',
      whatsapp: settings.business_whatsapp || '',
      taxId: settings.business_vat_id || '',
    }

    const invoiceOrder: InvoiceOrder = {
      order_number: order.order_number,
      invoice_number: order.invoice_number,
      invoice_date: order.invoice_date || order.created_at,
      corrected_at: correctedAt(order.corrected_at),
      customer_name: order.customer_name,
      subtotal: parseFloat(order.subtotal),
      tax_amount: parseFloat(order.tax_amount),
      total_amount: parseFloat(order.total_amount),
      discount_amount: parseFloat(order.discount_amount || '0'),
      shipping_amount: parseFloat(order.shipping_amount || '0'),
      taxable_amount: parseFloat(order.taxable_amount || '0'),
      cgst_amount: parseFloat(order.cgst_amount || '0'),
      sgst_amount: parseFloat(order.sgst_amount || '0'),
      igst_amount: parseFloat(order.igst_amount || '0'),
      is_igst: order.is_igst || false,
      buyer_gstin: order.buyer_gstin || null,
      order_date: order.created_at,
      shipped_at: order.shipped_at || '',
      destination: [order.city, order.state].filter(Boolean).join(', '),
      currency: order.currency || null,
      tax_lines: order.tax_lines,
      prices_include_tax: order.prices_include_tax,
      recipient_locale: order.recipient_locale,
      store_locale: order.store_locale,
    }

    const namedItems = await inDocumentLanguage(orderItems || [], order, 'product_name', 'both')
    const invoiceItems: InvoiceOrderItem[] = withAddonLines(namedItems.map((item: any) => ({
      id: String(item.id),
      product_name: item.product_name,
      hsn_code: item.hsn_code || null,
      gst_rate: parseFloat(item.gst_rate || '0'),
      quantity: item.quantity,
      unit_price: parseFloat(item.unit_price),
      total_price: parseFloat(item.total_price),
      discount_amount: parseFloat(item.discount_amount || '0'),
      mrp: item.mrp != null ? parseFloat(item.mrp) : null,
      sold_unit_factor: item.sold_unit_factor != null ? parseFloat(item.sold_unit_factor) : null,
      taxable_amount: parseFloat(item.taxable_amount || '0'),
      cgst_amount: parseFloat(item.cgst_amount || '0'),
      sgst_amount: parseFloat(item.sgst_amount || '0'),
      igst_amount: parseFloat(item.igst_amount || '0'),
      buy_mode: item.buy_mode || 'unit',
      buy_unit: item.buy_unit || null,
      is_digital: !!item.is_digital,
    })), await loadAddonRows(orderId))

    const buyerAddress: InvoiceBuyerAddress = {
      full_name: order.full_name || order.customer_name || '',
      address_line1: order.address_line1 || '',
      address_line2: order.address_line2 || null,
      city: order.city || '',
      state: order.state || '',
      postal_code: order.postal_code || '',
      phone: order.address_phone || order.customer_phone || '',
      country_code: order.country_code || null,
    }

    let billingAddress: InvoiceBuyerAddress | undefined
    if (order.billing_address_id && order.billing_address_id !== order.shipping_address_id) {
      const billAddr = await queryOne(
        `SELECT
          COALESCE((o.billing_address_snapshot->>'full_name'), a.full_name) AS full_name,
          COALESCE((o.billing_address_snapshot->>'address_line1'), a.address_line1) AS address_line1,
          COALESCE((o.billing_address_snapshot->>'address_line2'), a.address_line2) AS address_line2,
          COALESCE((o.billing_address_snapshot->>'city'), a.city) AS city,
          COALESCE((o.billing_address_snapshot->>'state'), a.state) AS state,
          COALESCE((o.billing_address_snapshot->>'postal_code'), a.postal_code) AS postal_code,
          COALESCE((o.billing_address_snapshot->>'country_code'), a.country_code) AS country_code,
          COALESCE((o.billing_address_snapshot->>'phone'), a.phone) AS phone
         FROM orders o
         LEFT JOIN addresses a ON a.id = $1
         WHERE o.id = $2`,
        [order.billing_address_id, orderId]
      )
      if (billAddr) {
        billingAddress = {
          full_name: billAddr.full_name || '',
          address_line1: billAddr.address_line1 || '',
          address_line2: billAddr.address_line2 || null,
          city: billAddr.city || '',
          state: billAddr.state || '',
          postal_code: billAddr.postal_code || '',
          phone: billAddr.phone || '',
          country_code: billAddr.country_code || null,
        }
      }
    }

    const isCancelled = isVoided
    const safeFileName = order.invoice_number.replace(/\//g, '-')
    const voidSuffix = order.status === 'returned' ? '-RETURNED' : order.status === 'cancelled' ? '-CANCELLED' : ''
    const downloadName = isVoided ? `${safeFileName}${voidSuffix}.pdf` : `${safeFileName}.pdf`

    let pdfBuffer: Buffer
    // After every read above: the store's region for the document and its number's year.
    const region = await getStoreRegion()

    if (order.source === 'cash_sale') {
      const receiptBusiness: ReceiptBusinessSettings = {
        legalName: settings.business_legal_name || '',
        tradeName: settings.business_trade_name || '',
        address: settings.business_address || '',
        phone: settings.business_phone || '',
        gstin: settings.business_gstin || '',
        taxId: settings.business_vat_id || '',
        region,
      }

      const receiptOrder: ReceiptOrder = {
        invoice_number: order.invoice_number,
        invoice_date: order.invoice_date || order.created_at,
        payment_mode: order.payment_mode || 'Cash',
        customer_name: order.customer_name,
        notes: order.notes || '',
        taxable_amount: parseFloat(order.taxable_amount || '0'),
        cgst_amount: parseFloat(order.cgst_amount || '0'),
        sgst_amount: parseFloat(order.sgst_amount || '0'),
        igst_amount: parseFloat(order.igst_amount || '0'),
        is_igst: order.is_igst || false,
        total_amount: parseFloat(order.total_amount),
        currency: order.currency || null,
        tax_lines: order.tax_lines,
        prices_include_tax: order.prices_include_tax,
        recipient_locale: order.recipient_locale,
        store_locale: order.store_locale,
      }

      const receiptItems: ReceiptItem[] = namedItems.map((item: any) => ({
        product_name: item.product_name,
        quantity: item.quantity,
        unit_price: parseFloat(item.unit_price),
        total_price: parseFloat(item.total_price),
        taxable_amount: parseFloat(item.taxable_amount || '0'),
        cgst_amount: parseFloat(item.cgst_amount || '0'),
        sgst_amount: parseFloat(item.sgst_amount || '0'),
        igst_amount: parseFloat(item.igst_amount || '0'),
        gst_rate: parseFloat(item.gst_rate || '0'),
        hsn_code: item.hsn_code || null,
      }))

      pdfBuffer = await generateReceiptPDF(receiptOrder, receiptItems, receiptBusiness)
    } else {
      const voidLabel = order.status === 'returned' ? 'RETURNED' : 'CANCELLED'
      // Tax-free (Bill of Supply) when the order carries no GST at all.
      const taxFree =
        parseFloat(order.tax_amount || '0') === 0 &&
        parseFloat(order.cgst_amount || '0') +
          parseFloat(order.sgst_amount || '0') +
          parseFloat(order.igst_amount || '0') ===
          0
      const { company, taxId } = await businessBuyer(order, region)
      pdfBuffer = await generateInvoicePDF(
        { ...invoiceOrder, buyer_gstin: taxId, ...(await invoiceDispatch(order, region)) },
        invoiceItems,
        { ...business, region },
        { ...buyerAddress, company },
        billingAddress && { ...billingAddress, company },
        isCancelled,
        voidLabel,
        taxFree
      )
    }

    if (!isCancelled && order.source !== 'cash_sale') {
      const fy = documentFinancialYear(new Date(order.invoice_date || order.created_at), region)
      const s3Url = await uploadInvoicePDF(pdfBuffer, order.invoice_number, fy)

      await query('UPDATE invoices SET pdf_url = $1 WHERE order_id = $2', [s3Url, orderId])
    }

    return new NextResponse(new Uint8Array(pdfBuffer), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${downloadName}"`,
        'Content-Length': String(pdfBuffer.length),
      },
    })
  } catch (err) {
    console.error('order invoice', err)
    return NextResponse.json({ error: 'Failed to generate invoice' }, { status: 500 })
  }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const admin = await authenticateAdmin(request)
    if (!admin) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    // The button is on the order page (orders:write); invoice staff may issue one too.
    if (!hasScope(admin.role, admin.scopes, 'orders:write') && !hasScope(admin.role, admin.scopes, 'invoices:write')) {
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
    }

    const orderId = id

    const order = await queryOne(`SELECT id, invoice_number, payment_status, status, ${ajioInvoiceSql('orders')} AS ajio_invoice FROM orders WHERE id = $1`, [
      orderId,
    ])
    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 })
    }

    // "Already exists" would make the button link to a PDF we don't have.
    if (order.ajio_invoice) {
      return NextResponse.json({ error: ajioHeld(order.invoice_number) }, { status: 409 })
    }

    if (order.invoice_number) {
      return NextResponse.json({ message: 'Invoice already exists', invoiceNumber: order.invoice_number })
    }

    if (order.payment_status !== 'paid') {
      return NextResponse.json({ error: 'Invoice can only be generated after payment is completed' }, { status: 400 })
    }

    if (order.status === 'pending' || order.status === 'cancelled') {
      return NextResponse.json({ error: `Invoice cannot be generated for ${order.status} orders` }, { status: 400 })
    }

    const pdfBuffer = await generateOrderInvoice(orderId)

    if (!pdfBuffer) {
      return NextResponse.json({ error: 'Invoice generation failed. Ensure GST is enabled.' }, { status: 400 })
    }

    const updated = await queryOne('SELECT invoice_number FROM orders WHERE id = $1', [orderId])

    return NextResponse.json({ success: true, invoiceNumber: updated?.invoice_number || null })
  } catch (err) {
    console.error('order invoice', err)
    return NextResponse.json({ error: 'Failed to generate invoice' }, { status: 500 })
  }
}
