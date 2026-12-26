// A checkout paid on PayPal's page. The amount is the server's own (draftCharge, shared with Stripe), written in
// PayPal's decimals; a total PayPal can't take whole (forint, yen, Taiwan dollar) is refused, never rounded. The PayPal
// order is remembered as a pending intent, so the order is made once whichever capture comes first: the return page's
// or the webhook's.
import 'server-only'
import { createHash } from 'crypto'
import { verifyDraftToken } from '@/lib/orders/order-draft'
import { currentBrandNameAsync } from '@/lib/catalog/brand'
import { resolveTenant } from '@/lib/tenancy/tenant-context'
import { draftCharge, recordPaymentIntent, safeReturnPath, type ChargeResult } from '../online-checkout'
import { approveLink, createPaypalOrder } from './client'
import { paypalAmount, paypalLocale } from './mode'
import type { PaypalAccount } from './account'

/** PayPal-Request-Id for one draft: a retry of the same click gets the same PayPal order back. */
export const orderRequestId = (draftToken: string): string => `jeffi-po-${createHash('sha256').update(draftToken).digest('hex').slice(0, 40)}`

/** Marks the PayPal orders this store made, so a webhook for another app on the same account is left alone. */
export const paypalCustomId = (slug: string): string => `jeffi:${slug}`

export type PaypalStartResult =
  | { ok: true; url: string; orderId: string }
  | Extract<ChargeResult, { ok: false }>
  | { ok: false; status: number; code: 'not_whole' | 'currency'; message?: string }

export async function startPaypalCheckout(opts: {
  account: PaypalAccount
  draftToken: string
  userId: string
  /** The host the shopper is on, where they are signed in. */
  origin: string
  ordersPath: string
  cancelPath: string
  locale?: string | null
  country: string
}): Promise<PaypalStartResult> {
  const draft = await verifyDraftToken(opts.draftToken)
  if (!draft) return { ok: false, status: 400, code: 'invalid_draft' }
  const charge = await draftCharge(draft, opts.userId)
  if (!charge.ok) return charge
  const amount = paypalAmount(charge.amountMinor, charge.currency)
  if (!amount.ok) return { ok: false, status: 400, code: amount.reason }
  const slug = (await resolveTenant())?.slug ?? ''
  const to = encodeURIComponent(safeReturnPath(opts.ordersPath, '/account/orders'))
  const back = safeReturnPath(opts.cancelPath, '/cart')
  const order = await createPaypalOrder(
    opts.account.creds,
    {
      value: amount.value,
      currency: charge.currency,
      brandName: (await currentBrandNameAsync().catch(() => '')) || slug || '-',
      locale: paypalLocale(opts.locale ?? '', opts.country),
      // PayPal adds token (its order ID) and PayerID; the return page takes the payment.
      returnUrl: `${opts.origin}/api/paypal/return?to=${to}&back=${encodeURIComponent(back)}`,
      cancelUrl: `${opts.origin}${back}`,
      customId: paypalCustomId(slug),
      description: (await currentBrandNameAsync().catch(() => '')) || slug || '-',
    },
    orderRequestId(opts.draftToken)
  )
  await recordPaymentIntent(order.id, opts.draftToken, opts.userId, charge.amountMinor, charge.currency)
  const url = approveLink(order)
  if (!url) return { ok: false, status: 502, code: 'invalid_draft' }
  return { ok: true, url, orderId: order.id }
}
