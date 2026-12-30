// Refunds of payments taken on a store's own PayPal account: the app's own, asked for inside refundAcrossPayments, and
// those made on PayPal's own pages, which arrive by webhook and are recorded once as external refunds.
import 'server-only'
import { createHash } from 'crypto'
import { credentialOwnerId } from '@/lib/integrations/owner'
import type { Store } from '@/lib/payments/capture'
import { parseGw, recordCompanyRefund, updateOwnRefund } from '../hosted-refund'
import { paypalAccountFor } from './account'
import { refundPaypalCapture, type PaypalRefund } from './client'
import { minorFromPaypal, paypalAmount } from './mode'
import { captureIdOf } from './events'

/** Marks the app's own refunds, so the webhook only moves their status on. */
const OWN_PREFIX = 'jeffi-rf:'

/** payment_refunds.status for a PayPal refund status. */
export const paypalRefundStatus = (s: PaypalRefund['status'] | undefined): 'processed' | 'failed' | 'pending' =>
  s === 'COMPLETED' ? 'processed' : s === 'FAILED' || s === 'CANCELLED' ? 'failed' : 'pending'

/**
 * A PayPal refund, shaped like a Razorpay refund entity so the same records apply. The PayPal-Request-Id repeats for a
 * retry of the same refund (same payment, same count of earlier refunds, same amount and purpose) and nothing else.
 */
export async function refundPaypalPayment(
  p: { id: string; transaction_id: string | null; gateway_response: unknown; currency?: string | null },
  minor: number,
  opts: { purpose: string; tenantId?: string | null }
) {
  const account = await paypalAccountFor(opts.tenantId ?? (await credentialOwnerId()))
  if (!account) throw new Error('PayPal is not connected for this store now. Refund this payment on PayPal; it is recorded here when PayPal reports it.')
  const gw = parseGw(p.gateway_response)
  const captureId = String(gw.paypal_capture_id ?? p.transaction_id ?? '')
  if (!captureId) throw new Error('This payment has no PayPal capture to refund against')
  const currency = String(gw.currency ?? p.currency ?? '')
  const amount = paypalAmount(minor, currency)
  if (!amount.ok) throw new Error('PayPal takes this currency in whole amounts only: refund a whole amount, or refund on PayPal.')
  const earlier = Array.isArray(gw.partial_refunds) ? gw.partial_refunds.length : 0
  const requestId = `jeffi-rf-${createHash('sha256').update(`${p.id}:${earlier}:${minor}:${opts.purpose}`).digest('hex').slice(0, 40)}`
  const r = await refundPaypalCapture(account.creds, captureId, { currency_code: currency, value: amount.value }, `${OWN_PREFIX}${opts.purpose}`, requestId)
  return { id: r.id, payment_id: p.transaction_id!, amount: minor, status: paypalRefundStatus(r.status), notes: { purpose: opts.purpose } }
}

/** PAYMENT.CAPTURE.REFUNDED / PAYMENT.REFUND.FAILED from a store's PayPal webhook. */
export async function onPaypalRefund(type: string, r: PaypalRefund, store: Store): Promise<'recorded' | 'updated' | 'failed' | 'duplicate' | 'ignored'> {
  if (!r?.id) return 'ignored'
  const status = type === 'PAYMENT.REFUND.FAILED' ? 'failed' : paypalRefundStatus(r.status)
  if (r.custom_id?.startsWith(OWN_PREFIX)) return updateOwnRefund({ id: r.id, status, failureReason: null }, 'PayPal')
  // Made on PayPal's own pages: record it once, as an external refund, when it has not failed.
  if (status === 'failed') return 'ignored'
  const captureId = captureIdOf(r)
  const currency = r.amount?.currency_code ?? null
  if (!captureId || !currency) return 'ignored'
  const amountMinor = minorFromPaypal(r.amount!.value, currency)
  if (!Number.isFinite(amountMinor)) return 'ignored'
  return recordCompanyRefund({ gateway: 'paypal', method: 'paypal_dashboard', transactionId: captureId, refundId: r.id, amountMinor, currency, store })
}
