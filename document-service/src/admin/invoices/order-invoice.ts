import { NextRequest, NextResponse } from '../../next'
import { queryOne, queryMany, query, withTransaction } from '@jeffi/tenancy'
import { ownOrderSql } from '@jeffi/api-contracts'
import { orderAddressJoinSql, orderAddressSql } from '@jeffi/gst'
import { authenticateAnyUser as authenticateUser, authenticateAdmin } from '../../auth'
import { hasScope } from '../../lib/scopes'
import { generateInvoicePDF, InvoiceBusinessSettings } from '../../lib/invoice-pdf'
import { invoiceAddressesOf, invoiceLineOf, invoiceOrderOf } from '../../lib/invoice-order'
import { generateReceiptPDF, ReceiptBusinessSettings, ReceiptOrder, ReceiptItem } from '../../lib/receipt-pdf'
import { uploadInvoicePDF, presignStoredUrl } from '@jeffi/tenancy'
import { documentFinancialYear, getStoreRegion } from '../../lib/store-region'
import { assignInvoiceNumber, generateOrderInvoice } from '../../lib/invoice'
import { mailIfItWaited, unnumbered } from '../../lib/converted-invoice'
import { issuesInvoiceNumbers, theirInvoiceHeld, theirInvoiceSql } from '../../lib/marketplace-guard'
import { localeColumns } from '../../lib/doc-text'
import { inDocumentLanguage } from '../../lib/item-names'
import { loadAddonRows, withAddonLines } from '../../lib/invoice-addons'
import { invoiceDispatch } from '../../lib/invoice-dispatch'
import { businessBuyer } from '../../lib/business-buyer'
import { correctedAtSql } from '../../lib/invoice-correction'
import { takeMissingStock } from '../../lib/invoice-stock'
import { storeDisposition } from '../../lib/file-name'

// On its way: cash and credit orders get their number at Processing and are paid later.
const UNDER_WAY = ['processing', 'shipped', 'out_for_delivery', 'delivered']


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
        a.full_name, a.address_line1, a.address_line2, a.city, a.state, a.postal_code, a.country_code, a.phone AS address_phone,
        ${orderAddressSql('o', 'billing')} AS billing_address,
        ${localeColumns('users.id = o.user_id')}, ${correctedAtSql('o')} AS corrected_at,
        ${ownOrderSql('o', '$2', userAuth?.portal === true)} AS mine
       FROM orders o
       ${orderAddressJoinSql('a', 'o')}
       WHERE o.id = $1`,
      [orderId, userAuth?.userId ?? null]
    )

    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 })
    }

    if (userAuth && !adminAuth && order.user_id !== userAuth.userId && !order.mine) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    if (!order.invoice_number) {
      return NextResponse.json({ error: 'Invoice not available for this order' }, { status: 404 })
    }

    const invoiceRecord = await queryOne('SELECT pdf_url FROM invoices WHERE order_id = $1', [orderId])
    // The marketplace's number sits on the order alone (ours also get an invoices row): that document isn't ours to render.
    if (issuesInvoiceNumbers(order.source) && !invoiceRecord) {
      return NextResponse.json({ error: theirInvoiceHeld(order.source, order.invoice_number) }, { status: 404 })
    }

    const isVoided = order.status === 'cancelled' || order.status === 'returned'
    const kind = order.source === 'cash_sale' ? 'receipt' : 'invoice'
    if (invoiceRecord?.pdf_url && !isVoided) {
      return NextResponse.redirect(await presignStoredUrl(invoiceRecord.pdf_url, 3600, await storeDisposition(kind, { number: order.invoice_number, party: order.customer_name }, true)))
    }

    const orderItems = await queryMany('SELECT * FROM order_items WHERE order_id = $1 ORDER BY created_at, id', [orderId])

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

    const namedItems = await inDocumentLanguage(orderItems || [], order, 'product_name', 'both')
    const invoiceItems = withAddonLines(namedItems.map(invoiceLineOf), await loadAddonRows(orderId))
    const { buyer, billing } = invoiceAddressesOf(order)

    const isCancelled = isVoided
    const mark = !isVoided ? null : order.status === 'returned' ? 'RETURNED' : order.status === 'cancelled' ? 'CANCELLED' : null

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
        { ...invoiceOrderOf(order), buyer_gstin: taxId, ...(await invoiceDispatch(order, region)) },
        invoiceItems,
        { ...business, region },
        { ...buyer, company },
        billing && { ...billing, company },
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
        'Content-Disposition': await storeDisposition(kind, { number: order.invoice_number, party: order.customer_name, mark }),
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

    const order = await queryOne(`SELECT id, source, invoice_number, payment_status, status, ${theirInvoiceSql('orders')} AS ajio_invoice FROM orders WHERE id = $1`, [
      orderId,
    ])
    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 })
    }

    // "Already exists" would make the button link to a PDF we don't have.
    if (order.ajio_invoice) {
      return NextResponse.json({ error: theirInvoiceHeld(order.source, order.invoice_number) }, { status: 409 })
    }

    if (order.invoice_number) {
      return NextResponse.json({ message: 'Invoice already exists', invoiceNumber: order.invoice_number })
    }

    // An order on processing whose goods never left the stock takes them first, as shipping it does.
    const short = order.status === 'processing' ? await takeMissingStock(orderId) : null
    if (short) return NextResponse.json({ error: short }, { status: 409 })

    if (order.payment_status !== 'paid') {
      if (!UNDER_WAY.includes(order.status)) {
        return NextResponse.json({ error: 'The invoice is made when the payment is in, or when the order moves to Processing' }, { status: 400 })
      }
      const { now, invoiceNumber } = await withTransaction(async client => ({
        now: await unnumbered(client, orderId),
        invoiceNumber: await assignInvoiceNumber(client, orderId),
      }))
      if (now) await mailIfItWaited(orderId)
      return NextResponse.json({ success: true, invoiceNumber })
    }

    if (order.status === 'pending' || order.status === 'cancelled') {
      return NextResponse.json({ error: `Invoice cannot be generated for ${order.status} orders` }, { status: 400 })
    }

    const pdfBuffer = await generateOrderInvoice(orderId)

    if (!pdfBuffer) {
      return NextResponse.json({ error: 'Invoice generation failed. Ensure GST is enabled.' }, { status: 400 })
    }

    const updated = await queryOne('SELECT invoice_number FROM orders WHERE id = $1', [orderId])
    await mailIfItWaited(orderId)

    return NextResponse.json({ success: true, invoiceNumber: updated?.invoice_number || null })
  } catch (err) {
    console.error('order invoice', err)
    return NextResponse.json({ error: 'Failed to generate invoice' }, { status: 500 })
  }
}
