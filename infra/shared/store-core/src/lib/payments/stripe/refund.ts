// Refunds of card payments taken on a store's own Stripe account: the app's own, asked for inside refundAcrossPayments,
// and those made in Stripe's dashboard, which arrive by webhook and are recorded as external refunds.
import 'server-only'
import { createHash } from 'crypto'
import { credentialOwnerId } from '@/lib/integrations/owner'
import type { Store } from '@/lib/payments/capture'
import { parseGw, recordCompanyRefund, updateOwnRefund } from '../hosted-refund'
import { stripeAccountFor } from './account'
import { createRefund, type StripeRefund } from './client'

/** payment_refunds.status for a Stripe refund status. */
export const refundStatusOf = (s: StripeRefund['status'] | undefined): 'processed' | 'failed' | 'pending' =>
  s === 'succeeded' ? 'processed' : s === 'failed' || s === 'canceled' ? 'failed' : 'pending'

/**
 * A Stripe refund, shaped like a Razorpay refund entity so the same records apply. The idempotency key repeats for a
 * retry of the same refund (same payment, same count of earlier refunds, same amount and purpose) and nothing else.
 */
export async function refundStripePayment(
  p: { id: string; transaction_id: string | null; gateway_response: unknown },
  minor: number,
  opts: { purpose: string; tenantId?: string | null }
) {
  const account = await stripeAccountFor(opts.tenantId ?? (await credentialOwnerId()))
  if (!account) throw new Error('Stripe is not connected for this store now. Refund this card payment in the Stripe dashboard; it is recorded here when Stripe reports it.')
  const gw = parseGw(p.gateway_response)
  const pi = String(gw.stripe_payment_intent ?? p.transaction_id ?? '')
  if (!pi.startsWith('pi_')) throw new Error('This card payment has no Stripe payment to refund against')
  const earlier = Array.isArray(gw.partial_refunds) ? gw.partial_refunds.length : 0
  const key = `jeffi-rf-${createHash('sha256').update(`${p.id}:${earlier}:${minor}:${opts.purpose}`).digest('hex').slice(0, 40)}`
  const r = await createRefund(account.key, { paymentIntent: pi, amountMinor: minor, metadata: { jeffi_purpose: opts.purpose } }, key)
  return { id: r.id, payment_id: p.transaction_id!, amount: minor, status: refundStatusOf(r.status), notes: { purpose: opts.purpose } }
}

/** refund.created / refund.updated / refund.failed from a store's Stripe webhook. */
export async function onStripeRefund(type: string, r: StripeRefund, store: Store): Promise<'recorded' | 'updated' | 'failed' | 'duplicate' | 'ignored'> {
  if (!r?.id || !r.payment_intent) return 'ignored'
  const status = type === 'refund.failed' ? 'failed' : refundStatusOf(r.status)
  if (r.metadata?.jeffi_purpose) return updateOwnRefund({ id: r.id, status, failureReason: r.failure_reason ?? null }, 'Stripe')
  // Made in Stripe's dashboard: record it once, as an external refund, when it has not failed.
  if (status === 'failed') return 'ignored'
  return recordCompanyRefund({ gateway: 'stripe', method: 'stripe_dashboard', transactionId: r.payment_intent, refundId: r.id, amountMinor: r.amount, currency: r.currency ?? null, store })
}
