// A checkout paid on Stripe's page. The amount is the server's own (draftCharge, shared with PayPal). The session is
// remembered as a pending intent in the store's currency, so the webhook can make the order when the shopper never
// comes back: commitDraftFromCapture, as for every other online payment.
import 'server-only'
import { createHash } from 'crypto'
import { verifyDraftToken } from '@/lib/orders/order-draft'
import { currentBrandNameAsync } from '@/lib/catalog/brand'
import { resolveTenant } from '@/lib/tenancy/tenant-context'
import { draftCharge, recordPaymentIntent, safeReturnPath, type ChargeResult } from '../online-checkout'
import { createCheckoutSession } from './client'
import type { StripeAccount } from './account'

export { draftCharge, safeReturnPath, type ChargeResult } from '../online-checkout'

/** Stripe's idempotency key for one draft: a retry of the same click gets the same session back. */
export const sessionIdempotencyKey = (draftToken: string): string => `jeffi-cs-${createHash('sha256').update(draftToken).digest('hex').slice(0, 40)}`

export type StartResult = { ok: true; url: string; sessionId: string } | Extract<ChargeResult, { ok: false }>

/** Opens a Checkout Session for a signed draft and records its intent. */
export async function startStripeCheckout(opts: {
  account: StripeAccount
  draftToken: string
  userId: string
  email?: string | null
  /** The host the shopper is on, where they are signed in. */
  origin: string
  ordersPath: string
  cancelPath: string
  locale?: string | null
}): Promise<StartResult> {
  const draft = await verifyDraftToken(opts.draftToken)
  if (!draft) return { ok: false, status: 400, code: 'invalid_draft' }
  const charge = await draftCharge(draft, opts.userId)
  if (!charge.ok) return charge
  const slug = (await resolveTenant())?.slug ?? ''
  const to = encodeURIComponent(safeReturnPath(opts.ordersPath, '/account/orders'))
  const session = await createCheckoutSession(
    opts.account.key,
    {
      amountMinor: charge.amountMinor,
      currency: charge.currency,
      // Stripe's page names the store; the line is the whole order.
      description: (await currentBrandNameAsync().catch(() => '')) || slug || '-',
      // Stripe fills in {CHECKOUT_SESSION_ID}; the return only shows the order the webhook made.
      successUrl: `${opts.origin}/api/stripe/return?session_id={CHECKOUT_SESSION_ID}&to=${to}`,
      cancelUrl: `${opts.origin}${safeReturnPath(opts.cancelPath, '/cart')}`,
      clientReferenceId: opts.userId,
      metadata: { jeffi_store: slug, jeffi_user: opts.userId, jeffi_kind: 'order_draft' },
      customerEmail: opts.email ?? null,
      // Stripe's shortest life, just past the draft's own 30 minutes.
      expiresAt: Math.floor(Date.now() / 1000) + 31 * 60,
      locale: opts.locale ?? null,
    },
    sessionIdempotencyKey(opts.draftToken)
  )
  await recordPaymentIntent(session.id, opts.draftToken, opts.userId, charge.amountMinor, charge.currency)
  if (!session.url) return { ok: false, status: 502, code: 'invalid_draft' }
  return { ok: true, url: session.url, sessionId: session.id }
}
