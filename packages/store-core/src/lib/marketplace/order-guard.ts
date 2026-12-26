import { queryOne } from '@/lib/shared/db'
import { salesChannel } from './channels'
import { CHANNEL_LABEL, isOrderChannel } from './types'

// Amazon, Myntra, AJIO and Flipkart orders are fulfilled from the order's marketplace panel: the marketplace's courier ships them, so
// the Orders page must not mark them shipped by hand, change their status (stock is already moved
// by the marketplace events) or book them with Delhivery.

// Refunds, invoices, payment, e-documents, edits, customer mail and the storefront's cancel/return reviews belong to the
// marketplace for these orders too, so the same guard refuses them (409).
// AJIO: staff may generate the order's invoice (some sellers raise their own), but nothing amends or emails
// it and no IRN is made here. document-service lib/marketplace-guard.ts follows the same rule.

export type RefusalKind =
  | 'status'
  | 'delhivery'
  | 'return_pickup'
  | 'refund'
  | 'invoice'
  | 'payment_status'
  | 'einvoice'
  | 'ewaybill'
  | 'adjustment'
  | 'variant_change'
  | 'shipment_update'
  | 'address_change'
  | 'ask_unavailable'
  | 'customer_mail'
  | 'review'

const STOREFRONT_ONLY: Partial<Record<RefusalKind, string>> = {
  refund: 'refunds',
  invoice: 'invoices',
  payment_status: 'payment status',
  einvoice: 'e-invoices',
  ewaybill: 'e-way bills',
  adjustment: 'order adjustments',
  variant_change: 'variant changes',
  shipment_update: 'shipment updates',
  address_change: 'address changes',
  ask_unavailable: 'item availability requests',
  customer_mail: 'customer emails',
  review: 'cancel and return reviews',
}

const AJIO_EINVOICE = "This is an AJIO order: its e-invoice (IRN) isn't handled here. Where AJIO raises the invoice, AJIO handles the IRN; if you raise your own, use your e-invoice portal."

/** The 409 message for a marketplace order, or null when the order is not one. */
export function marketplaceRefusal(source: string | null | undefined, kind: RefusalKind): string | null {
  if (!isOrderChannel(source)) return null
  const name = CHANNEL_LABEL[source]
  // Our invoice like every order's; a number the marketplace issued is guarded where invoices are made.
  if (kind === 'invoice' && salesChannel(source)?.issuesInvoiceNumbers) return null
  if (kind === 'einvoice' && source === 'ajio') return AJIO_EINVOICE
  const what = STOREFRONT_ONLY[kind]
  if (what) return `This is a ${name} order: ${name} handles ${what}, so this isn't available here. Use the order's marketplace panel or the ${name} page.`
  if (kind === 'delhivery') return `This is a ${name} order: ${name}'s courier ships it, so it can't be sent to Delhivery. Download its label from the order's marketplace panel.`
  if (kind === 'return_pickup') return `${name} collects returns for this order. Record the return on the ${name} page's Returns tab.`
  return `This is a ${name} order: its status comes from ${name}. Accept and dispatch it on the ${name} page; ${name}'s courier ships it.`
}

export async function marketplaceRefusalFor(orderId: string, kind: RefusalKind): Promise<string | null> {
  const row = await queryOne<{ source: string | null; export_type?: string | null }>(`SELECT source, export_type FROM orders WHERE id = $1`, [orderId]).catch(() => null)
  // A sale abroad: the seller is the exporter, its invoice and IRN are the store's own.
  if (row?.export_type && (kind === 'invoice' || kind === 'einvoice')) return null
  return marketplaceRefusal(row?.source, kind)
}
