import { getStateCode, gstinStateCode, stateFromCode, supplyStateCode } from '@jeffi/gst'
import type { InvoiceBuyerAddress, InvoiceOrder, InvoiceOrderItem } from './invoice-pdf'
import { separateBilling } from './billing-address'
import { correctedAt, isRegistered } from './invoice-correction'
import { invoiceExportOf } from './export-invoice'

const num = (v: any) => parseFloat(v || '0')

// What an invoice prints of an order's rows, the same whether it is made, drawn again or downloaded by its buyer.

/** With a buyer billed apart, the paper's one place of supply (supplyStateCode, by the order's own GSTIN), named as an
 *  address in that state types it; '' otherwise, each block keeping its own state. */
export function placeOfSupplyOf(o: any): string {
  const bill = separateBilling(o)
  const code = bill ? supplyStateCode({ shipTo: o.state, billTo: { gstin: o.buyer_gstin } }) : ''
  if (!code) return ''
  return [o.state, bill!.state].find(s => s && getStateCode(s) === code) || stateFromCode(code).replace(/ And /g, ' and ')
}

/** The block that names it: the buyer's when the buyer's GSTIN decided it, else the consignee's, where the goods go. */
export const placeOfSupplyBlock = (o: any): 'buyer' | 'consignee' => (gstinStateCode(o.buyer_gstin) ? 'buyer' : 'consignee')

/** The order's row, its delivery address joined as columns. */
export const invoiceOrderOf = (o: any): InvoiceOrder => ({
  order_number: o.order_number,
  invoice_number: o.invoice_number,
  invoice_date: o.invoice_date || o.created_at,
  corrected_at: correctedAt(o.corrected_at),
  customer_name: o.customer_name,
  subtotal: num(o.subtotal),
  tax_amount: num(o.tax_amount),
  total_amount: num(o.total_amount),
  discount_amount: num(o.discount_amount),
  business_discount_amount: num(o.business_discount_amount),
  shipping_amount: num(o.shipping_amount),
  cod_fee_amount: num(o.cod_fee_amount),
  taxable_amount: num(o.taxable_amount),
  cgst_amount: num(o.cgst_amount),
  sgst_amount: num(o.sgst_amount),
  igst_amount: num(o.igst_amount),
  is_igst: o.is_igst || false,
  buyer_gstin: o.buyer_gstin || null,
  place_of_supply: placeOfSupplyOf(o),
  place_of_supply_block: placeOfSupplyBlock(o),
  exported: invoiceExportOf(o),
  order_date: o.created_at,
  shipped_at: o.shipped_at || '',
  estimated_delivery_date: o.estimated_delivery_date || null,
  destination: [o.city, o.state].filter(Boolean).join(', '),
  ...(isRegistered(o)
    ? { irn: o.irn, irn_ack_no: o.irn_ack_no || null, irn_ack_dt: o.irn_ack_dt || null, signed_qr_code: o.signed_qr || null }
    : {}),
  payment_link_url: o.payment_link_url || null,
  eway_bill_no: o.eway_bill_no || null,
  currency: o.currency || null,
  tax_lines: o.tax_lines,
  prices_include_tax: o.prices_include_tax,
  recipient_locale: o.recipient_locale,
  store_locale: o.store_locale,
})

/** One of its order_items rows. */
export const invoiceLineOf = (i: any): InvoiceOrderItem & { id: string } => ({
  id: String(i.id),
  product_name: i.product_name,
  hsn_code: i.hsn_code || null,
  gst_rate: num(i.gst_rate),
  quantity: i.quantity,
  unit_price: parseFloat(i.unit_price),
  total_price: parseFloat(i.total_price),
  discount_amount: num(i.discount_amount),
  mrp: i.mrp != null ? parseFloat(i.mrp) : null,
  sold_unit_factor: i.sold_unit_factor != null ? parseFloat(i.sold_unit_factor) : null,
  taxable_amount: num(i.taxable_amount),
  cgst_amount: num(i.cgst_amount),
  sgst_amount: num(i.sgst_amount),
  igst_amount: num(i.igst_amount),
  buy_mode: i.buy_mode || 'unit',
  buy_unit: i.buy_unit || null,
  is_digital: !!i.is_digital,
})

const addressOf = (a: any): InvoiceBuyerAddress => ({
  full_name: a.full_name || '',
  address_line1: a.address_line1 || '',
  address_line2: a.address_line2 || null,
  city: a.city || '',
  state: a.state || '',
  postal_code: a.postal_code || '',
  phone: a.phone || '',
  country_code: a.country_code || null,
})

/** Whom it goes to, and whom it is billed to where that differs. */
export function invoiceAddressesOf(o: any): { buyer: InvoiceBuyerAddress; billing?: InvoiceBuyerAddress } {
  const billing = separateBilling(o)
  return {
    buyer: addressOf({ ...o, full_name: o.full_name || o.customer_name, phone: o.address_phone || o.customer_phone }),
    ...(billing ? { billing: addressOf(billing) } : {}),
  }
}
