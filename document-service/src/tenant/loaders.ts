import { queryMany, queryOne } from '@jeffi/tenancy'
import { orderAddressJoinSql, orderAddressSql } from '@jeffi/gst'
import { theirInvoiceSql } from '../lib/marketplace-guard'
import { generateInvoicePDF, type InvoiceBusinessSettings } from '../lib/invoice-pdf'
import { invoiceAddressesOf, invoiceLineOf, invoiceOrderOf } from '../lib/invoice-order'
import { generateReceiptPDF, type ReceiptBusinessSettings, type ReceiptOrder, type ReceiptItem } from '../lib/receipt-pdf'
import { generateQuotationPDF, type QuotationBusiness } from '../lib/quotation-pdf'
import { quotationPaperLine } from '../lib/quotation-line'
import { generatePurchaseOrderPDF, type POItem, type POBusinessSettings } from '../lib/po-pdf'
import { purchaseOrderLines } from '../lib/po-lines'
import { localeColumns, QUOTATION_RECIPIENT } from '../lib/doc-text'
import { getStoreRegion } from '../lib/store-region'
import { inDocumentLanguage } from '../lib/item-names'
import { loadAddonRows, withAddonLines } from '../lib/invoice-addons'
import { gatewayMethodName, invoiceDispatch, manualMethodName } from '../lib/invoice-dispatch'
import { businessBuyer } from '../lib/business-buyer'
import { correctedAtSql } from '../lib/invoice-correction'
import { storeFileName } from '../lib/file-name'

export async function businessSettings(): Promise<Record<string, string>> {
  const rows = await queryMany<{ key: string; value: string }>(`SELECT key, value FROM site_settings WHERE key LIKE 'business_%' OR key LIKE 'bank_%'`)
  const s: Record<string, string> = {}
  for (const r of rows) s[r.key] = r.value || ''
  return s
}

export const invoiceBusiness = (s: Record<string, string>): InvoiceBusinessSettings => ({
  gstin: s.business_gstin || '', legalName: s.business_legal_name || '', tradeName: s.business_trade_name || '',
  address: s.business_address || '', state: s.business_state || '', stateCode: s.business_state_code || '',
  phone: s.business_phone || '', email: s.business_email || '',
  bankName: s.bank_name || '', bankAccount: s.bank_account || '', bankIfsc: s.bank_ifsc || '', bankBranch: s.bank_branch || '',
  holderName: s.bank_holder_name || '', sealUrl: s.business_seal_url || '', city: s.business_city || '', whatsapp: s.business_whatsapp || '',
  taxId: s.business_vat_id || '',
})

const num = (v: any) => parseFloat(v || '0')

// ── invoice (orders.view_token) ──
// No page or PDF for AJIO's own invoice number.
export async function loadInvoice(token: string) {
  const order = await queryOne<any>(
    `SELECT o.*, a.full_name, a.address_line1, a.address_line2, a.city, a.state, a.postal_code, a.country_code, a.phone AS address_phone,
       ${orderAddressSql('o', 'billing')} AS billing_address,
       ${localeColumns('users.id = o.user_id')}, ${correctedAtSql('o')} AS corrected_at
     FROM orders o ${orderAddressJoinSql('a', 'o')}
     WHERE o.view_token = $1 AND o.invoice_number IS NOT NULL
       AND NOT ${theirInvoiceSql('o')}`,
    [token]
  )
  if (!order) return null
  const items = await queryMany<any>(`SELECT * FROM order_items WHERE order_id = $1 ORDER BY created_at, id`, [order.id])
  const settings = await businessSettings()
  const region = await getStoreRegion()
  const payment_method_name = (await manualMethodName(order)) ?? (region.isIndia ? null : await gatewayMethodName(order))
  const { company, taxId } = await businessBuyer(order, region)
  return { order: { ...order, payment_method_name, buyer_company: company, buyer_tax_id: taxId }, items, settings }
}

export async function invoicePdf({ order, items: sold, settings: s }: NonNullable<Awaited<ReturnType<typeof loadInvoice>>>): Promise<{ buffer: Buffer; filename: string }> {
  // A tax record keeps the name it was sold under; the customer's language is added under it.
  const items = await inDocumentLanguage(sold, order, 'product_name', 'both')
  const filename = await storeFileName(order.source === 'cash_sale' ? 'receipt' : 'invoice', {
    number: order.invoice_number, party: order.customer_name, mark: order.status === 'returned' ? 'RETURNED' : order.status === 'cancelled' ? 'CANCELLED' : null,
  })
  if (order.source === 'cash_sale') {
    const business: ReceiptBusinessSettings = { legalName: s.business_legal_name || '', tradeName: s.business_trade_name || '', address: s.business_address || '', phone: s.business_phone || '', gstin: s.business_gstin || '', taxId: s.business_vat_id || '' }
    const ro: ReceiptOrder = {
      invoice_number: order.invoice_number, invoice_date: order.invoice_date || order.created_at, payment_mode: order.payment_mode || 'Cash',
      customer_name: order.customer_name, notes: order.notes || '', taxable_amount: num(order.taxable_amount), cgst_amount: num(order.cgst_amount),
      sgst_amount: num(order.sgst_amount), igst_amount: num(order.igst_amount), is_igst: order.is_igst || false, total_amount: num(order.total_amount),
      currency: order.currency || null, recipient_locale: order.recipient_locale, store_locale: order.store_locale,
    tax_lines: order.tax_lines, prices_include_tax: order.prices_include_tax,
    }
    const ri: ReceiptItem[] = items.map((i: any) => ({
      product_name: i.product_name, quantity: i.quantity, unit_price: num(i.unit_price), total_price: num(i.total_price), taxable_amount: num(i.taxable_amount),
      cgst_amount: num(i.cgst_amount), sgst_amount: num(i.sgst_amount), igst_amount: num(i.igst_amount), gst_rate: num(i.gst_rate),
      hsn_code: i.hsn_code || null,
    }))
    return { buffer: await generateReceiptPDF(ro, ri, { ...business, region: await getStoreRegion() }), filename }
  }
  const ii = withAddonLines(items.map(invoiceLineOf), await loadAddonRows(order.id))
  const { buyer, billing } = invoiceAddressesOf(order)
  const cancelled = order.status === 'cancelled' || order.status === 'returned'
  const taxFree = num(order.tax_amount) === 0 && num(order.cgst_amount) + num(order.sgst_amount) + num(order.igst_amount) === 0
  const region = await getStoreRegion()
  const business = { ...invoiceBusiness(s), region }
  const { company, taxId } = await businessBuyer(order, region)
  return { buffer: await generateInvoicePDF({ ...invoiceOrderOf(order), buyer_gstin: taxId, ...(await invoiceDispatch(order, region)) }, ii, business, { ...buyer, company }, billing && { ...billing, company }, cancelled, order.status === 'returned' ? 'RETURNED' : 'CANCELLED', taxFree), filename }
}

// ── quotation ──
export async function loadQuotation(token: string) {
  const qt = await queryOne<any>(`SELECT *, ${localeColumns(QUOTATION_RECIPIENT)} FROM quotations WHERE view_token = $1`, [token])
  if (!qt) return null
  const items = await queryMany<any>(`SELECT * FROM quotation_items WHERE quotation_id = $1 ORDER BY position`, [qt.id])
  return { qt, items, settings: await businessSettings() }
}

export async function quotationPdf({ qt, items, settings }: NonNullable<Awaited<ReturnType<typeof loadQuotation>>>) {
  const business: QuotationBusiness = invoiceBusiness(settings)
  const pdfItems = (await inDocumentLanguage(items, qt, 'description', 'replace')).map(quotationPaperLine)
  return { buffer: await generateQuotationPDF(qt, pdfItems, { ...business, region: await getStoreRegion() }), filename: await storeFileName('quotation', { number: qt.quote_number, party: qt.buyer_name || qt.consignee_name }) }
}

// ── purchase order ──
export async function loadPurchaseOrder(token: string) {
  const po = await queryOne<any>(
    `SELECT po.*, s.name AS supplier_name, s.contact_name, s.email AS supplier_email, s.address AS supplier_address, s.gstin AS supplier_gstin,
       ${localeColumns('LOWER(users.email) = LOWER(s.email)')}
     FROM purchase_orders po JOIN suppliers s ON s.id = po.supplier_id WHERE po.view_token = $1`,
    [token]
  )
  if (!po) return null
  const items = await purchaseOrderLines(po.id)
  const grns = await queryMany<any>(
    `SELECT g.id, g.grn_number, g.received_date, g.notes,
            json_agg(json_build_object('po_item_id', gi.po_item_id, 'quantity_received', gi.quantity_received, 'unit_cost', gi.unit_cost,
              'purchase_unit_factor', gi.purchase_unit_factor, 'tax_rate', poi.tax_rate, 'gst_inclusive', poi.gst_inclusive) ORDER BY gi.id) AS grn_items
     FROM grns g JOIN grn_items gi ON gi.grn_id = g.id JOIN purchase_order_items poi ON poi.id = gi.po_item_id
     WHERE g.po_id = $1 GROUP BY g.id ORDER BY g.received_date DESC, g.created_at DESC`,
    [po.id]
  )
  return { po, items, grns, settings: await businessSettings() }
}

export async function purchaseOrderPdf({ po, items, settings: s }: NonNullable<Awaited<ReturnType<typeof loadPurchaseOrder>>>) {
  const business: POBusinessSettings = { legalName: s.business_legal_name || '', tradeName: s.business_trade_name || '', address: s.business_address || '', phone: s.business_phone || '', email: s.business_email || '', gstin: s.business_gstin || '', stateCode: s.business_state_code || '' }
  const poItems: POItem[] = items.map((i: any) => ({ ...i, quantity: Number(i.quantity), unit_cost: Number(i.unit_cost) }))
  return { buffer: await generatePurchaseOrderPDF(po, poItems, { ...business, region: await getStoreRegion() }), filename: await storeFileName('purchase_order', { number: po.po_number, party: po.supplier_name }) }
}
