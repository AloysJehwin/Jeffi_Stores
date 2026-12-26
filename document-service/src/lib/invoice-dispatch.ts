import { INDIA_REGION } from '@jeffi/i18n'
import { queryOne } from '@jeffi/tenancy'
import type { DocumentRegion } from './doc-region'

// Store-core's MANUAL_MODE: paid by hand with a method the store set up (PayPal, Wise…).
const MANUAL_MODE = 'manual_method'

/** That method's name, from the copy the order kept; null for every other order. */
export async function manualMethodName(order: { id: string; payment_mode?: string | null }): Promise<string | null> {
  if (order.payment_mode !== MANUAL_MODE) return null
  const row = await queryOne<{ name: string | null }>(
    `SELECT gateway_response->'method'->>'name' AS name FROM payments
      WHERE order_id = $1 AND payment_gateway = $2 ORDER BY created_at DESC LIMIT 1`,
    [order.id, MANUAL_MODE]
  )
  return row?.name?.trim() || null
}

// A payment taken on the store's own Stripe or PayPal account (stores outside India); the company's name is the method's.
// Asked one company at a time, Stripe first.
const CARD_GATEWAYS: Record<string, string> = { stripe: 'Stripe' }
const WALLET_GATEWAYS: Record<string, string> = { paypal: 'PayPal' }

const firstGateway = (orderId: string, names: Record<string, string>) =>
  queryOne<{ payment_gateway: string }>(
    `SELECT payment_gateway FROM payments
      WHERE order_id = $1 AND payment_gateway = ANY($2::text[]) AND status IN ('completed', 'refunded') ORDER BY created_at LIMIT 1`,
    [orderId, Object.keys(names)]
  )

/** The company that took the order's payment, by name; null for every other order. Asked only abroad. */
export async function gatewayMethodName(order: { id: string; payment_status?: string | null }): Promise<string | null> {
  if (order.payment_status !== 'paid' && order.payment_status !== 'refunded') return null
  for (const names of [CARD_GATEWAYS, WALLET_GATEWAYS]) {
    const row = await firstGateway(order.id, names)
    if (row) return names[row.payment_gateway] ?? null
  }
  return null
}

// i18n-keys: documents.tally.paymentMode.*
// An Indian invoice's Mode/Terms of Payment by the order's mode. A gateway's payment, and a mode not listed (a hand-paid
// method, a business order's agreed one, a marketplace's), keeps Online Payment.
const PAYMENT_TERMS: Record<string, string> = {
  cash: 'receipt.cash',
  card: 'receipt.mode.card',
  upi: 'receipt.mode.upi',
  upi_manual: 'receipt.mode.upi',
  upi_qr: 'receipt.mode.upiQr',
  cod: 'tally.paymentMode.cod',
  bank_transfer: 'tally.paymentMode.bankTransfer',
  cheque: 'tally.paymentMode.cheque',
  credit: 'tally.paymentMode.credit',
}

interface PaidHow {
  payment_mode?: string | null
  paid_via?: string | null
  payment_status?: string | null
  source?: string | null
}

/** The documents key naming how an Indian order was paid or is to be paid; null for one paid online. 'cash' can be only the
 *  column's default: a shop order's stays online, as Finance counts it, and a typed invoice was paid the way paid_via says,
 *  or is on credit while it isn't paid. */
export function paymentTermsKey(order: PaidHow): string | null {
  let mode = String(order.payment_mode ?? '').toLowerCase()
  if (mode === 'cash' && (order.source ?? 'online') === 'online') return null
  if (mode === 'cash' && order.source === 'offline') {
    mode = ['unpaid', 'pending', 'partial'].includes(order.payment_status ?? '') ? 'credit' : (order.paid_via || mode).toLowerCase()
  }
  return PAYMENT_TERMS[mode] ?? null
}

/** How the online invoice names an order's payment: the method by name, else the kind of payment in the PDF's words
 *  (Bank Transfer, Cash), never its stored code; null leaves it to the payment's status. */
export const paymentModeText = (
  order: PaidHow & { payment_method_name?: string | null },
  t: (key: string) => string
): string | null => {
  if (order.payment_method_name) return order.payment_method_name
  const key = paymentTermsKey(order)
  return key ? t(key) : null
}

export interface InvoiceDispatch {
  payment_mode: string
  /** India: the documents key naming the kind of payment, printed in payment_mode's place. */
  payment_terms_key?: string
  tracking_number: string
  shipping_method: string
}

/** The PDF's payment and dispatch boxes. An Indian store's name the kind of payment (Online Payment for a gateway's) and
 * keep their dispatch words; elsewhere they name the method the buyer pays with and the carrier staff typed, and stay
 * empty when neither is known. */
export async function invoiceDispatch(order: any, region: Pick<DocumentRegion, 'country'>): Promise<InvoiceDispatch> {
  if (region.country === INDIA_REGION.country) {
    const termsKey = paymentTermsKey(order)
    return {
      payment_mode: termsKey ? '' : order.payment_status === 'paid' ? 'Online Payment' : '',
      ...(termsKey ? { payment_terms_key: termsKey } : {}),
      tracking_number: order.tracking_number || '',
      shipping_method: order.shipping_method || '',
    }
  }
  return {
    payment_mode: (await manualMethodName(order)) ?? (await gatewayMethodName(order)) ?? '',
    tracking_number: order.tracking_number || order.awb_number || '',
    shipping_method: order.courier_name || order.shipping_method || '',
  }
}
