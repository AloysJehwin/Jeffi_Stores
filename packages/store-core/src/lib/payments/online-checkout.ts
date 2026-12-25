// What every payment on a company's own page shares, Stripe's and PayPal's: what the signed draft costs now (cart,
// coupon, business discount, shipping, add-ons, plus the store's tax where prices leave it out), refused on the same
// rules as the other online payments; a same-site way back; and the pending intent the order is later made from.
import 'server-only'
import { query, queryOne } from '@/lib/shared/db'
import { hashCartItems, type DraftPayload } from '@/lib/orders/order-draft'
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
import { toMinorUnits } from '@jeffi/i18n'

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

/** The checkout waiting on the company: the order is made from it once, by whichever answer comes first. */
export const recordPaymentIntent = (ref: string, draftToken: string, userId: string, amountMinor: number, currency: string) =>
  query(
    `INSERT INTO pending_payment_intents (razorpay_order_id, draft_token, user_id, amount_paise, currency)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (razorpay_order_id) DO NOTHING`,
    [ref, draftToken, userId, amountMinor, currency]
  )
