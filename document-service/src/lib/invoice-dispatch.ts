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

/** How the online invoice names an order's payment; null leaves it to the payment's status. */
export const paymentModeText = (order: { payment_mode?: string | null; payment_method_name?: string | null }): string | null =>
  order.payment_method_name || (order.payment_mode !== MANUAL_MODE && order.payment_mode) || null

export interface InvoiceDispatch {
  payment_mode: string
  tracking_number: string
  shipping_method: string
}

/** The PDF's payment and dispatch boxes. An Indian store's keep their words; elsewhere they name the method the buyer
 * pays with and the carrier staff typed, and stay empty when neither is known. */
export async function invoiceDispatch(order: any, region: Pick<DocumentRegion, 'country'>): Promise<InvoiceDispatch> {
  if (region.country === INDIA_REGION.country) {
    return {
      payment_mode: order.payment_status === 'paid' ? 'Online Payment' : '',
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
