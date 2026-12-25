// A checkout paid on Stripe's page. The amount is the server's own, worked out from the signed draft as the Razorpay
// draft is (cart, coupon, business discount, shipping, add-ons) plus the store's tax where prices leave it out. The
// session is remembered as a pending intent in the store's currency, so the webhook can make the order when the
// shopper never comes back: commitDraftFromCapture, as for every other online payment.
import 'server-only'
import { createHash } from 'crypto'
import { toMinorUnits } from '@jeffi/i18n'
import { query, queryOne } from '@/lib/shared/db'
import { verifyDraftToken, hashCartItems, type DraftPayload } from '@/lib/orders/order-draft'
import { loadActiveCart, cartSubtotal, cartItemsForHash, validateCouponForUser, cartLineAddons, buyNowAddons } from '@/lib/orders/order-commit'
import { cartLineTotal } from '@/lib/orders/cart-line-price'
import { addonsTotal } from '@/lib/catalog/product-addons'
import { checkoutStockError } from '@/lib/orders/placement'
import { cartLimitError } from '@/lib/orders/cart-limit'
import { getFeatureFlags } from '@/lib/catalog/site-controls'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { roundStoreMoney } from '@/lib/orders/store-money'
import { taxPreview } from '@/lib/tax/order-tax'
import { countryCodeFor } from '@/lib/shared/address-formats'
import { currentBrandNameAsync } from '@/lib/catalog/brand'
import { resolveTenant } from '@/lib/tenancy/tenant-context'
import { createCheckoutSession } from './client'
import type { StripeAccount } from './account'

export type ChargeResult =
  | { ok: true; amount: number; amountMinor: number; currency: string }
  | { ok: false; status: number; code: 'invalid_draft' | 'forbidden' | 'cart_empty' | 'cart_changed' | 'cart_limit' | 'stock' | 'zero_total'; message?: string }

/** What the draft costs now, in the store's currency; refused on the same rules as the other online payments. */
export async function draftCharge(draft: DraftPayload, userId: string): Promise<ChargeResult> {
  if (draft.userId !== userId) return { ok: false, status: 403, code: 'forbidden' }
  const { gstEnabled } = await getFeatureFlags()
  const { currency } = await getStoreRegion()
  let subtotal = 0
  let addons = 0
  let lines: { productId?: string | null; amount: number }[] = []
  if (draft.mode === 'cart') {
    const cart = await loadActiveCart(userId)
    if (cart.length === 0) return { ok: false, status: 400, code: 'cart_empty' }
    if (draft.cartHash && draft.cartHash !== hashCartItems(cartItemsForHash(cart))) return { ok: false, status: 409, code: 'cart_changed' }
    const limit = await cartLimitError(cart)
    if (limit) return { ok: false, status: 409, code: 'cart_limit', message: limit }
    const stock = await checkoutStockError(
      cart.map(i => ({
        product_id: i.product_id,
        variant_id: i.variant_id,
        sub_variant_id: i.sub_variant_id,
        quantity: i.quantity,
        buy_unit: i.buy_unit,
        product_name: i.products?.name,
        variant_name: i.sub_variant?.sub_variant_name || i.variant?.variant_name,
        is_digital: i.products?.is_digital,
      }))
    )
    if (stock) return { ok: false, status: 409, code: 'stock', message: stock }
    subtotal = cartSubtotal(cart, gstEnabled)
    const perLine = await cartLineAddons(cart, gstEnabled)
    addons = addonsTotal(perLine)
    lines = cart.flatMap((i, n) => [{ productId: i.product_id, amount: cartLineTotal(i as any, gstEnabled, currency) }, ...(perLine[n] ?? []).map(a => ({ amount: Number(a.total || 0) }))])
  } else if (draft.mode === 'buyNow' && draft.buyNowItem) {
    const b = draft.buyNowItem
    const stock = b.isDigital
      ? null
      : await checkoutStockError([{ product_id: b.productId, variant_id: b.variantId, sub_variant_id: b.subVariantId, quantity: b.qty, buy_unit: b.buyUnit }])
    if (stock) return { ok: false, status: 409, code: 'stock', message: stock }
    subtotal = b.price * b.qty
    const own = await buyNowAddons(b, gstEnabled)
    addons = addonsTotal([own])
    lines = [{ productId: b.productId, amount: subtotal }, ...own.map(a => ({ amount: Number(a.total || 0) }))]
  } else {
    return { ok: false, status: 400, code: 'invalid_draft' }
  }

  let discount = 0
  if (draft.couponId) {
    const r = await validateCouponForUser({ couponId: draft.couponId, userId, subtotal })
    if (r.ok) discount = r.appliedDiscount
  }
  const business = draft.businessDiscountAmount || 0
  const shipping = draft.shippingAmount || 0
  const address = await queryOne<{ country: string | null; state: string | null }>(`SELECT country, state FROM addresses WHERE id = $1 AND user_id = $2`, [draft.addressId, userId])
  // Where the prices leave the tax out, it comes on top, as the order works it out from its rows.
  const tax = await taxPreview({
    lines,
    discount,
    business: business > 0 ? { userId, amount: business } : null,
    shipping,
    country: address?.country ? countryCodeFor(address.country) : null,
    state: address?.state ?? null,
  })
  const amount = roundStoreMoney(Math.max(0, subtotal - discount - business + shipping) + addons + (tax?.added ?? 0), currency)
  const amountMinor = toMinorUnits(amount, currency)
  if (!(amountMinor > 0)) return { ok: false, status: 400, code: 'zero_total' }
  return { ok: true, amount, amountMinor, currency }
}

/** Only a same-site path survives: no scheme, no host, no backslash. */
export const safeReturnPath = (v: unknown, fallback: string): string =>
  typeof v === 'string' && /^\/(?!\/)[^\s\\]*$/.test(v) && v.length <= 500 ? v : fallback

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
  await query(
    `INSERT INTO pending_payment_intents (razorpay_order_id, draft_token, user_id, amount_paise, currency)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (razorpay_order_id) DO NOTHING`,
    [session.id, opts.draftToken, opts.userId, charge.amountMinor, charge.currency]
  )
  if (!session.url) return { ok: false, status: 502, code: 'invalid_draft' }
  return { ok: true, url: session.url, sessionId: session.id }
}
