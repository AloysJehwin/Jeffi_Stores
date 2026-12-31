import type { PoolClient } from 'pg'
import { queryMany, queryOne, withTransaction } from '@/lib/shared/db'
import { calculateGST, round2 } from '@/lib/catalog/gst'
import { ownUnitPrice } from '@/lib/catalog/pricing'
import { CATEGORY_HSN_SQL } from '@/lib/catalog/catalog-defaults'
import { createDraftInvoice } from '@/lib/documents/invoice'
import { resolveCheckoutEdd } from '@/lib/shipping/edd-resolve'
import type { DraftBuyNowItem, DraftCartItem, DraftDelivery } from '@/lib/orders/order-draft'
import { recordDeliverySpeed } from '@/lib/shipping/delivery-speed'
import { lineExtraDays } from '@/lib/shipping/option-delivery'
import { loadOptionDelivery } from '@/lib/shipping/option-delivery-load'
import { getFeatureFlags, getBusinessValues } from '@/lib/catalog/site-controls'
import { afterOrderPlaced, checkoutStockError, placedOrderStatus } from '@/lib/orders/placement'
import { newOrderNumber } from '@/lib/orders/order-number'
import { entryNumber } from '@/lib/numbering/entry-number'
import { grantOrderEntitlements } from '@/lib/orders/entitlements'
import { digitalUnitError } from '@/lib/catalog/digital-units'
import { sellingUnitsFor } from '@/lib/catalog/unit-factor'
import { boughtUnit } from '@/lib/catalog/bought-unit'
import { buyableQuantity, validatePurchaseQuantity } from '@/lib/catalog/selling-unit'
import { attachMetaClickIds, attachOrderAttribution } from '@/lib/orders/attribution'
import { queueAdsConversion } from '@/lib/google-ads/conversions/queue'
import type { Attribution } from '@/lib/shared/attribution'
import { cartLineAddonInput, insertOrderAddons, resolveLineAddons, type ResolvedAddon } from '@/lib/catalog/product-addons'
import { sellingUnitPrice, unitScopeSql } from '@jeffi/api-contracts/src/selling-units'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { INDIA_REGION } from '@/lib/region/store-region'
import { moneyCurrency, roundStoreLine, roundStoreMoney } from '@/lib/orders/store-money'
import { currencyDigits, fromMinorUnits } from '@jeffi/i18n'
import { taxOrder } from '@/lib/tax/order-tax'
import { recordBuyerTaxId } from '@/lib/orders/business-buyer'
import { ShippingRefused } from '@/lib/shipping/zones'
import { isInterStateOrder } from '@/lib/shipping/buyer-state'
import { cartLineTotal, cartLineUnitPrice } from '@/lib/orders/cart-line-price'
import { OPTION_HOLDS_SQL, OPTION_MISSING, optionMissingSql } from '@/lib/orders/cart-options'
import { addressCountryCode } from '@/lib/shared/address-formats'

export { cartLineTotal, cartLineUnitPrice }

export interface CartLine {
  product_id: string
  variant_id: string | null
  sub_variant_id: string | null
  quantity: number
  price_at_addition: number
  buy_mode: string
  buy_unit: string | null
  /** Picked services / warranty (product_addons ids). */
  addon_ids?: string[] | null
  /** Factor of buy_mode in the set in force; null when one piece is bought. */
  unit_factor?: number | string | null
  /** False when its option is switched off or isn't one of the product: no order is made of it. */
  option_holds?: boolean
  /** The store's currency, as store_currency() reads it. */
  currency?: string | null
  products: {
    id: string
    name: string
    sku: string | null
    base_price: number
    price_ex_gst: number | null
    gst_percentage: string | number | null
    hsn_code: string | null
    category_id: string | null
    mrp: number | null
    extra_delivery_days: number | null
    handling_days?: number | null
    is_digital?: boolean
  }
  variant: {
    id: string
    variant_name: string
    sku: string
    price: number | null
    price_ex_gst: number | null
    mrp: number | null
  } | null
  sub_variant: {
    id: string
    sub_variant_name: string
    sku: string | null
    price: number | null
    price_ex_gst: number | null
    mrp: number | null
  } | null
}

export async function loadActiveCart(userId: string): Promise<CartLine[]> {
  return queryMany<CartLine>(
    `
    SELECT
      ci.product_id, ci.variant_id, ci.sub_variant_id, ci.quantity, ci.price_at_addition,
      ci.buy_mode, ci.buy_unit, ci.addon_ids::text[] AS addon_ids,
      (SELECT pu.factor FROM product_units pu
        WHERE ${unitScopeSql('pu', 'ci.product_id', 'ci.variant_id', 'ci.sub_variant_id')}
          AND pu.unit = ci.buy_mode AND ci.buy_mode <> 'unit'
        LIMIT 1) AS unit_factor,
      ${OPTION_HOLDS_SQL} AS option_holds,
      public.store_currency() AS currency,
      json_build_object(
        'id', p.id, 'name', p.name, 'sku', p.sku,
        'base_price', p.base_price, 'price_ex_gst', p.price_ex_gst,
        'gst_percentage', p.gst_percentage, 'hsn_code', p.hsn_code,
        'category_id', p.category_id, 'mrp', p.mrp,
        'extra_delivery_days', p.extra_delivery_days,
        'handling_days', p.handling_days,
        'is_digital', COALESCE(p.is_digital, FALSE)
      ) AS products,
      CASE WHEN ci.variant_id IS NOT NULL THEN
        json_build_object(
          'id', pv.id, 'variant_name', pv.variant_name, 'sku', pv.sku,
          'price', pv.price, 'price_ex_gst', pv.price_ex_gst, 'mrp', pv.mrp
        )
      ELSE NULL END AS variant,
      CASE WHEN ci.sub_variant_id IS NOT NULL THEN
        json_build_object(
          'id', psv.id, 'sub_variant_name', psv.sub_variant_name, 'sku', psv.sku,
          'price', psv.price, 'price_ex_gst', psv.price_ex_gst, 'mrp', psv.mrp
        )
      ELSE NULL END AS sub_variant
    FROM cart_items ci
    LEFT JOIN products p ON ci.product_id = p.id
    LEFT JOIN product_variants pv ON ci.variant_id = pv.id
    LEFT JOIN product_sub_variants psv ON ci.sub_variant_id = psv.id
    WHERE ci.user_id = $1 AND COALESCE(ci.saved_for_later, FALSE) = FALSE
      AND COALESCE(p.is_digital, FALSE) = FALSE -- digital is Buy Now only
  `,
    [userId]
  )
}

export function cartItemsForHash(items: CartLine[]): DraftCartItem[] {
  return items.map(i => ({
    productId: i.product_id,
    variantId: i.variant_id,
    subVariantId: i.sub_variant_id,
    quantity: Number(i.quantity),
    buyMode: i.buy_mode,
    buyUnit: i.buy_unit,
    priceAtAddition: Number(i.price_at_addition),
    addonIds: [...(i.addon_ids ?? [])].sort(),
  }))
}

/** Picked services / warranty of each cart line, priced. */
export function cartLineAddons(items: CartLine[], gstEnabled: boolean): Promise<ResolvedAddon[][]> {
  return resolveLineAddons(items.map(cartLineAddonInput), gstEnabled)
}

/** Picked services / warranty of a buy-now item, priced (one line). */
export async function buyNowAddons(item: DraftBuyNowItem, gstEnabled: boolean): Promise<ResolvedAddon[]> {
  const [lines] = await resolveLineAddons(
    [{ productId: item.productId, variantId: item.variantId, subVariantId: item.subVariantId, addonIds: item.addonIds ?? [], quantity: item.qty, buyMode: item.buyMode }],
    gstEnabled
  )
  return lines ?? []
}

export function cartSubtotal(items: CartLine[], gstEnabled: boolean): number {
  const sum = items.reduce((s, item) => s + cartLineTotal(item, gstEnabled), 0)
  return roundStoreLine(sum, items[0]?.currency)
}

export function cartTaxAmount(items: CartLine[], gstEnabled: boolean): number {
  if (!gstEnabled) return 0
  return items.reduce((sum, item) => {
    const lineTotal = cartLineUnitPrice(item, true) * Number(item.quantity)
    const gstRate = parseFloat(String(item.products.gst_percentage || '0'))
    return sum + (lineTotal - lineTotal / (1 + gstRate / 100))
  }, 0)
}

export async function resolveBuyNowItem(input: {
  productId: string
  variantId?: string | null
  subVariantId?: string | null
  qty: number
  buyMode?: string
  buyUnit?: string | null
  gstEnabled?: boolean
  /** Customer checkout: refuse more than is on hand when orders go straight to processing with stock checks. */
  checkStock?: boolean
  /** Customer checkout: refuse a quantity the unit isn't sold in (least, step, most), as the cart does. */
  checkQuantity?: boolean
  /** Picked services / warranty; ids not offered on this leaf are dropped. */
  addonIds?: string[] | null
}): Promise<
  | {
      ok: true
      item: {
        productId: string
        variantId: string | null
        subVariantId: string | null
        qty: number
        buyMode: string
        buyUnit: string | null
        price: number
        isDigital: boolean
        addonIds?: string[]
      }
    }
  | { ok: false; error: string }
> {
  if (!input.productId) return { ok: false, error: 'productId required' }
  let qty = Number(input.qty)
  if (!Number.isFinite(qty) || qty <= 0 || qty > 10_000) return { ok: false, error: 'Invalid qty' }

  const product = await queryOne<{
    id: string
    is_active: boolean
    base_price: string | number | null
    price_ex_gst: string | number | null
    gst_percentage: string | number | null
    stock_status: string | null
    is_digital: boolean | null
    option_missing: boolean
  }>(
    `SELECT p.id, p.is_active, p.base_price, p.price_ex_gst, p.gst_percentage, p.stock_status, p.is_digital,
            ${optionMissingSql('$2::uuid', '$3::uuid')} AS option_missing
       FROM products p WHERE p.id = $1`,
    [input.productId, input.variantId || null, input.subVariantId || null]
  )
  if (!product || !product.is_active) return { ok: false, error: 'Product not found or inactive' }
  if (product.option_missing) return { ok: false, error: OPTION_MISSING }
  const isDigital = product.is_digital === true
  if (isDigital) {
    const unitErr = digitalUnitError(input.buyMode, input.buyUnit)
    if (unitErr) return { ok: false, error: unitErr }
  }

  let variant: {
    id: string
    price: string | number | null
    price_ex_gst: string | number | null
    stock_status: string | null
  } | null = null
  const findVariant = (id: string) =>
    queryOne<NonNullable<typeof variant>>(
      `SELECT id, price, price_ex_gst, stock_status
         FROM product_variants
        WHERE id = $1 AND product_id = $2 AND is_active = TRUE`,
      [id, input.productId]
    )
  if (input.variantId) {
    variant = await findVariant(input.variantId)
    if (!variant) return { ok: false, error: 'Variant not found' }
  }

  let subVariant: {
    id: string
    variant_id: string
    price: string | number | null
    price_ex_gst: string | number | null
    stock_status: string | null
  } | null = null
  if (input.subVariantId) {
    subVariant = await queryOne(
      `SELECT id, variant_id::text, price, price_ex_gst, stock_status FROM product_sub_variants
        WHERE id = $1 AND product_id = $2 AND is_active = TRUE
          AND ($3::uuid IS NULL OR variant_id = $3::uuid)`,
      [input.subVariantId, input.productId, input.variantId || null]
    )
    if (!subVariant) return { ok: false, error: 'Sub-variant not found' }
    if (!variant) {
      variant = await findVariant(subVariant.variant_id)
      if (!variant) return { ok: false, error: 'Variant not found' }
    }
  }
  // A sub-option names its option too: the units and the price that hold for it come from there.
  const variantId = input.variantId || subVariant?.variant_id || null

  // Same rule the product page applies: the most specific selection decides purchasability.
  const stockStatus = (subVariant ?? variant ?? product).stock_status
  if (stockStatus === 'Out of Stock') return { ok: false, error: 'This item is currently out of stock' }

  // Resolve the unit price honouring the GST flag. Without an option: the price the page shows. With one:
  //  GST ON  → prefer price_ex_gst converted UP to incl-GST, else raw incl price.
  //  GST OFF → charge the stored ex-GST price directly, falling back to the incl price when ex-GST is null.
  const gstEnabled = input.gstEnabled !== false
  const gstPct = Number(product.gst_percentage ?? 0)
  const gstMultiplier = 1 + gstPct / 100
  function toInclGst(exGst: number) {
    return round2(exGst * gstMultiplier)
  }

  const rawPriceExGst = subVariant?.price_ex_gst ?? variant?.price_ex_gst ?? product.price_ex_gst ?? null
  const rawPrice = subVariant?.price ?? variant?.price ?? product.base_price ?? null
  const hasExGst = rawPriceExGst != null && Number(rawPriceExGst) > 0
  let price: number = !gstEnabled
    ? hasExGst
      ? Number(rawPriceExGst)
      : Number(rawPrice ?? 0)
    : hasExGst
      ? toInclGst(Number(rawPriceExGst))
      : Number(rawPrice ?? 0)
  if (!variant && !subVariant) price = ownUnitPrice(product, gstEnabled)
  const { currency } = await getStoreRegion()
  const { buyMode, buyUnit, unit, chosen } =
    isDigital ? { buyMode: 'unit', buyUnit: null, unit: null, chosen: false } : await boughtUnit({ ...input, variantId })
  if (unit) price = roundStoreMoney(sellingUnitPrice(price, unit.factor), currency)
  // Whoever named no unit didn't see its least quantity either.
  if (unit && chosen) qty = buyableQuantity(qty, unit)
  if (input.checkQuantity && !isDigital) {
    const held = validatePurchaseQuantity(qty, unit)
    if (!held.ok) return { ok: false, error: held.reason! }
  }
  if (!Number.isFinite(price) || price <= 0) return { ok: false, error: 'Could not resolve price for this product' }
  price = roundStoreMoney(price, currency)

  if (input.checkStock && !isDigital) {
    const stockError = await checkoutStockError([
      { product_id: input.productId, variant_id: variantId, sub_variant_id: input.subVariantId || null, quantity: qty, buy_unit: buyUnit },
    ])
    if (stockError) return { ok: false, error: stockError }
  }

  const addonIds =
    input.addonIds && input.addonIds.length && !isDigital
      ? (
          await resolveLineAddons(
            [{ productId: input.productId, variantId, subVariantId: input.subVariantId || null, addonIds: input.addonIds, quantity: qty, buyMode }],
            gstEnabled
          )
        )[0].map(a => a.addon_id)
      : []

  return {
    ok: true,
    item: {
      productId: input.productId,
      variantId,
      subVariantId: input.subVariantId || null,
      // A digital title is owned once — buy-now is always a single copy.
      qty: isDigital ? 1 : qty,
      buyMode,
      buyUnit,
      price,
      isDigital,
      addonIds,
    },
  }
}

export interface CouponValidation {
  appliedDiscount: number
  ok: boolean
  reason?: string
}

export async function validateCouponForUser(params: {
  couponId: string
  userId: string
  subtotal: number
}): Promise<CouponValidation> {
  const coupon = await queryOne<{
    id: string
    discount_type: string
    discount_value: number
    min_purchase_amount: number | null
    max_discount_amount: number | null
    usage_limit: number | null
    usage_limit_per_user: number | null
    times_used: number
    valid_from: string | null
    valid_until: string | null
    is_active: boolean
    generated_for_user_id: string | null
  }>(`SELECT * FROM coupons WHERE id = $1`, [params.couponId])

  if (!coupon || !coupon.is_active) return { appliedDiscount: 0, ok: false, reason: 'inactive' }

  // If coupon is restricted to a specific single user (generated_for_user_id)
  if (coupon.generated_for_user_id && coupon.generated_for_user_id !== params.userId) {
    return { appliedDiscount: 0, ok: false, reason: 'not_assigned_to_user' }
  }

  // If coupon has an eligible-users list, only those users may apply it
  const eligible = await queryOne<{ cnt: string }>(
    `SELECT COUNT(*) AS cnt FROM coupon_eligible_users WHERE coupon_id = $1`,
    [coupon.id]
  )
  if (eligible && parseInt(eligible.cnt, 10) > 0) {
    const allowed = await queryOne<{ cnt: string }>(
      `SELECT COUNT(*) AS cnt FROM coupon_eligible_users WHERE coupon_id = $1 AND user_id = $2`,
      [coupon.id, params.userId]
    )
    if (!allowed || parseInt(allowed.cnt, 10) === 0) {
      return { appliedDiscount: 0, ok: false, reason: 'not_assigned_to_user' }
    }
  }

  const now = new Date()
  const validFrom = coupon.valid_from ? new Date(coupon.valid_from) : null
  const validUntil = coupon.valid_until ? new Date(coupon.valid_until) : null
  if (validFrom && validFrom > now) return { appliedDiscount: 0, ok: false, reason: 'not_yet_valid' }
  if (validUntil && validUntil < now) return { appliedDiscount: 0, ok: false, reason: 'expired' }
  if (coupon.usage_limit !== null && coupon.times_used >= coupon.usage_limit) {
    return { appliedDiscount: 0, ok: false, reason: 'global_limit_reached' }
  }
  if (coupon.usage_limit_per_user !== null) {
    const usage = await queryOne<{ cnt: string }>(
      `SELECT COUNT(*) AS cnt FROM coupon_usage WHERE coupon_id = $1 AND user_id = $2`,
      [coupon.id, params.userId]
    )
    if (usage && parseInt(usage.cnt, 10) >= coupon.usage_limit_per_user) {
      return { appliedDiscount: 0, ok: false, reason: 'per_user_limit_reached' }
    }
  }
  if (coupon.min_purchase_amount !== null && params.subtotal < Number(coupon.min_purchase_amount)) {
    return { appliedDiscount: 0, ok: false, reason: 'below_min_purchase' }
  }

  let appliedDiscount: number
  if (coupon.discount_type === 'percentage') {
    appliedDiscount = (params.subtotal * Number(coupon.discount_value)) / 100
    if (coupon.max_discount_amount !== null) {
      appliedDiscount = Math.min(appliedDiscount, Number(coupon.max_discount_amount))
    }
  } else {
    appliedDiscount = Number(coupon.discount_value)
  }
  appliedDiscount = Math.min(appliedDiscount, params.subtotal)
  const { currency } = await getStoreRegion()
  return { appliedDiscount: roundStoreMoney(appliedDiscount, currency), ok: true }
}

export async function loadAddress(userId: string, addressId: string) {
  return queryOne<any>(`SELECT * FROM addresses WHERE id = $1 AND user_id = $2`, [addressId, userId])
}

export async function getMinOrderAmount(): Promise<number> {
  const row = await queryOne<{ value: string }>(`SELECT value FROM site_settings WHERE key = 'min_order_amount'`, [])
  return row ? parseFloat(row.value) || 0 : 0
}

interface ShippingQuoteItem {
  productId: string
  variantId?: string | null
  subVariantId?: string | null
  quantity: number
  /** The unit bought; computeShippingRate weighs it abroad only. */
  buyUnit?: string | null
}

export interface ShippingQuote {
  /** Transport charge only (excludes COD handling fee). */
  shipping: number
  /** COD handling fee — 0 for prepaid orders. Stored separately from shipping. */
  codFee: number
}

/**
 * The server's delivery charge. In India a failed or unserviceable quote answers 0 and the route falls back to the
 * amount the browser showed. Outside India the store's zone price is final: an address no zone takes throws
 * ShippingRefused and any other failure is rethrown, so an order there never ships free by accident.
 */
export async function quoteShipping(input: {
  destinationPin: string
  items: ShippingQuoteItem[]
  subtotal: number
  isCod?: boolean
  /** The address's country code; only a store outside India reads it. */
  country?: string | null
}): Promise<ShippingQuote> {
  try {
    const { computeShippingRate } = await import('@/lib/shipping/shipping-rate')
    const data = await computeShippingRate({
      destinationPin: input.destinationPin,
      country: input.country,
      cartItems: input.items.map(i => ({
        productId: i.productId,
        variantId: i.variantId || null,
        subVariantId: i.subVariantId || null,
        quantity: i.quantity,
        buyUnit: i.buyUnit || null,
      })),
      subtotal: input.subtotal,
      isCod: !!input.isCod,
    })
    const charge = Number(data.charge)
    const codFee = Number(data.codFee)
    const { currency, isIndia } = await getStoreRegion()
    if (!isIndia && !data.serviceable) throw new ShippingRefused(data.refusal ?? 'country')
    if (!isIndia && !(Number.isFinite(charge) && charge >= 0)) throw new Error('Shipping quote failed')
    return {
      shipping: Number.isFinite(charge) && charge >= 0 ? roundStoreMoney(charge, currency) : 0,
      codFee: Number.isFinite(codFee) && codFee >= 0 ? roundStoreMoney(codFee, currency) : 0,
    }
  } catch (err) {
    if (err instanceof ShippingRefused || !(await getStoreRegion().catch(() => INDIA_REGION)).isIndia) throw err
    return { shipping: 0, codFee: 0 }
  }
}

export async function findExistingUnpaidRazorpayOrder(userId: string) {
  return queryOne<{ id: string; order_number: string }>(
    `SELECT o.id, o.order_number FROM orders o
     INNER JOIN payments p ON p.order_id = o.id AND p.payment_gateway = 'razorpay'
     WHERE o.user_id = $1 AND o.payment_status = 'unpaid' AND o.status = 'pending'
     ORDER BY o.created_at DESC LIMIT 1`,
    [userId]
  )
}

export const DIGITAL_REQUIRES_ONLINE_PAYMENT = 'Digital items must be paid online'

export interface CommitInput {
  userId: string
  user: { email: string; phone: string | null; first_name: string | null; last_name: string | null; user_type?: string | null }
  addressId: string
  notes: string | null
  couponId: string | null
  shippingAmount: number
  codFeeAmount: number
  /** The captured payment; gateway/method default to Razorpay, gatewayResponse to the razorpay_* keys. */
  paymentRecord: {
    gatewayOrderId: string
    paymentId: string
    signature: string
    amountPaise: number
    gateway?: string
    method?: string
    vpa?: string | null
    gatewayResponse?: Record<string, unknown>
  } | null
  /** Buyer's click / UTM attribution (from the browser cookie; absent on webhook commits). */
  attribution?: Attribution | null
  /** Buyer's advertising-cookie choice (consent cookie); null when none was made. */
  adsConsent?: boolean | null
  /** Meta pixel browser/click ids (Conversions API). */
  metaClicks?: { fbp?: string; fbc?: string } | null
  /** Same-day promised at checkout (its price is already in shippingAmount). */
  delivery?: DraftDelivery | null
}

export interface CartCommitInput extends CommitInput {
  mode: 'cart'
  cartItems: CartLine[]
  subtotal: number
  taxAmount: number
  appliedDiscount: number
  businessDiscountAmount: number
}

export interface BuyNowCommitInput extends CommitInput {
  mode: 'buyNow'
  item: DraftBuyNowItem
  product: {
    id: string
    name: string
    sku: string | null
    gst_percentage: string | number | null
    hsn_code: string | null
    mrp: number | null
    extra_delivery_days?: number | null
    handling_days?: number | null
    is_digital?: boolean | null
  }
  variant: { id: string; variant_name: string; sku: string; mrp: number | null } | null
  subVariant: { id: string; sub_variant_name: string; sku: string | null; mrp: number | null } | null
  subtotal: number
  taxAmount: number
  appliedDiscount: number
  businessDiscountAmount: number
}

interface InsertedOrder {
  id: string
  order_number: string
  total_amount: string
  status: string
  currency?: string | null
}

async function ensureAddressOnOrder(client: PoolClient, userId: string, addressId: string) {
  const r = await client.query(`SELECT * FROM addresses WHERE id = $1 AND user_id = $2`, [addressId, userId])
  return r.rows[0] || null
}

/** `inTransaction` runs last inside the order's transaction (the event outbox writes its rows there). */
export interface CommitHooks {
  inTransaction?: (client: PoolClient, order: InsertedOrder) => Promise<void>
}

export async function commitOrder(input: CartCommitInput | BuyNowCommitInput, hooks?: CommitHooks): Promise<InsertedOrder> {
  // A paid order starts where Site Controls says: pending, or confirmed (processing follows after the commit).
  const placed = await placedOrderStatus()
  // The store's currency names the order and rounds its money; GST maths keeps round2.
  const { currency, country: storeCountry } = await getStoreRegion()
  // INR keeps the plain sums; other currencies add amounts already at their minor unit (whole yen).
  const money = (n: number) => roundStoreLine(n, currency)
  const subtotal = money(input.subtotal)
  const total = money(Math.max(
    0,
    subtotal - money(input.appliedDiscount) - money(input.businessDiscountAmount) + money(input.shippingAmount) + money(input.codFeeAmount)
  ))

  // The store's number format may print what is known here (Site Controls › Numbers); without one, today's. Taken before
  // the transaction: in it, checkouts that each hold a connection would wait on each other for a second one.
  const orderNumber = await entryNumber('order', {
    channel: 'online',
    payment: input.paymentRecord ? 'prepaid' : 'cod',
    customer: input.user.user_type === 'business' ? 'business' : 'retail',
    items: input.mode === 'cart' ? input.cartItems.length : 1,
  }, newOrderNumber, async () =>
    (await queryOne<{ state: string | null }>(`SELECT state FROM addresses WHERE id = $1 AND user_id = $2`, [input.addressId, input.userId]))?.state)

  const order = await withTransaction(async client => {
    const address = await ensureAddressOnOrder(client, input.userId, input.addressId)
    if (!address) throw new Error('Address not found')

    // is_digital is snapshotted from products at commit time (authoritative), never from the caller.
    const lineProductIds = input.mode === 'cart' ? input.cartItems.map(i => i.product_id) : [input.product.id]
    const digitalRes = await client.query<{ id: string }>(
      `SELECT id::text AS id FROM products WHERE id = ANY($1::uuid[]) AND is_digital = TRUE`,
      [lineProductIds]
    )
    const digitalIds = new Set(digitalRes.rows.map(r => r.id))
    const hasDigital = digitalIds.size > 0
    const allDigital = lineProductIds.length > 0 && lineProductIds.every(id => digitalIds.has(id))
    if (hasDigital && !input.paymentRecord) throw new Error(DIGITAL_REQUIRES_ONLINE_PAYMENT)
    const unitLines =
      input.mode === 'cart'
        ? input.cartItems.map(i => ({ productId: i.product_id, buyMode: i.buy_mode, buyUnit: i.buy_unit }))
        : [{ productId: input.product.id, buyMode: input.item.buyMode, buyUnit: input.item.buyUnit }]
    for (const l of unitLines) {
      const unitErr = digitalIds.has(l.productId) ? digitalUnitError(l.buyMode, l.buyUnit) : null
      if (unitErr) throw new Error(unitErr)
    }

    const pin = String(address.postal_code ?? '')
    const physicalLines = input.mode === 'cart' ? input.cartItems.filter(i => !digitalIds.has(i.product_id)) : []
    const options = await loadOptionDelivery(
      input.mode === 'cart'
        ? physicalLines.map(i => ({ variantId: i.variant_id, subVariantId: i.sub_variant_id }))
        : [{ variantId: input.item.variantId, subVariantId: input.item.subVariantId }]
    )
    const maxExtraDays =
      input.mode === 'cart'
        ? Math.max(0, ...physicalLines.map((i, k) => lineExtraDays(i.products.extra_delivery_days, options[k])))
        : lineExtraDays(input.product.extra_delivery_days, options[0])
    const maxHandlingDays =
      input.mode === 'cart'
        ? Math.max(0, ...physicalLines.map(i => Number(i.products.handling_days ?? 0)))
        : Number(input.product.handling_days ?? 0)
    const bv = await getBusinessValues()
    const estimatedDeliveryDate = allDigital
      ? null
      : await resolveCheckoutEdd({
          pin,
          store: bv,
          handlingDays: maxHandlingDays,
          extraDays: maxExtraDays,
          // Abroad the zone that takes the address dates it.
          country: addressCountryCode(address, storeCountry),
        })

    const customerName = `${input.user.first_name || ''} ${input.user.last_name || ''}`.trim() || 'Customer'
    const isGSTEnabled = (await getFeatureFlags()).gstEnabled
    const sellerStateCode = bv.businessStateCode
    const isIGST = isGSTEnabled ? isInterStateOrder(address, sellerStateCode) : false

    let orderTaxableAmount = 0
    let orderCgst = 0
    let orderSgst = 0
    let orderIgst = 0

    let itemRows: Array<{
      productId: string
      variantId: string | null
      subVariantId: string | null
      productName: string
      productSku: string | null
      variantName: string | null
      qty: number
      unitPrice: number
      itemTotal: number
      gstRate: number
      hsn: string | null
      gst: ReturnType<typeof calculateGST> | null
      buyMode: string
      buyUnit: string | null
      mrp: number | null
    }> = []

    if (input.mode === 'cart') {
      itemRows = input.cartItems.map(item => {
        const isFractional = item.buy_mode && item.buy_mode !== 'unit'
        const unitPrice = cartLineUnitPrice(item, isGSTEnabled, currency)
        const qty = isFractional ? Number(item.quantity) : Math.round(Number(item.quantity))
        const gstRate = parseFloat(String(item.products.gst_percentage || '0'))
        const itemTotal = money(unitPrice * qty)
        const gst = isGSTEnabled ? calculateGST(itemTotal, gstRate, isIGST) : null
        if (gst) {
          orderTaxableAmount += gst.taxableAmount
          orderCgst += gst.cgst
          orderSgst += gst.sgst
          orderIgst += gst.igst
        }
        const productName = item.sub_variant
          ? `${item.products.name}${item.variant ? ' - ' + item.variant.variant_name : ''} - ${item.sub_variant.sub_variant_name}`
          : item.variant
            ? `${item.products.name} - ${item.variant.variant_name}`
            : item.products.name
        const variantName = item.sub_variant
          ? `${item.variant?.variant_name ? item.variant.variant_name + ' / ' : ''}${item.sub_variant.sub_variant_name}`
          : item.variant?.variant_name || null
        return {
          productId: item.product_id,
          variantId: item.variant?.id || null,
          subVariantId: item.sub_variant?.id || null,
          productName,
          productSku: item.sub_variant?.sku || item.variant?.sku || item.products.sku,
          variantName,
          qty,
          unitPrice,
          itemTotal,
          gstRate,
          hsn: isGSTEnabled ? item.products.hsn_code || null : null,
          gst,
          buyMode: item.buy_mode || 'unit',
          buyUnit: item.buy_unit || null,
          mrp:
            item.sub_variant?.mrp != null
              ? Number(item.sub_variant.mrp)
              : item.variant?.mrp != null
                ? Number(item.variant.mrp)
                : item.products?.mrp != null
                  ? Number(item.products.mrp)
                  : null,
        }
      })
    } else {
      const i = input.item
      const isBuyNowFractional = i.buyMode && i.buyMode !== 'unit'
      const qty = isBuyNowFractional ? Number(i.qty) : Math.round(Number(i.qty))
      const unitPrice = Number(i.price)
      const itemTotal = money(unitPrice * qty)
      const gstRate = parseFloat(String(input.product.gst_percentage || '0'))
      const gst = isGSTEnabled ? calculateGST(itemTotal, gstRate, isIGST) : null
      if (gst) {
        orderTaxableAmount += gst.taxableAmount
        orderCgst += gst.cgst
        orderSgst += gst.sgst
        orderIgst += gst.igst
      }
      itemRows = [
        {
          productId: input.product.id,
          variantId: input.variant?.id || null,
          subVariantId: input.subVariant?.id || null,
          productName: input.subVariant
            ? `${input.product.name}${input.variant ? ' - ' + input.variant.variant_name : ''} - ${input.subVariant.sub_variant_name}`
            : input.variant
              ? `${input.product.name} - ${input.variant.variant_name}`
              : input.product.name,
          productSku: input.subVariant?.sku || input.variant?.sku || input.product.sku,
          variantName: input.subVariant
            ? `${input.variant?.variant_name ? input.variant.variant_name + ' / ' : ''}${input.subVariant.sub_variant_name}`
            : input.variant?.variant_name || null,
          qty,
          unitPrice,
          itemTotal,
          gstRate,
          hsn: isGSTEnabled ? input.product.hsn_code || null : null,
          gst,
          buyMode: i.buyMode || 'unit',
          buyUnit: i.buyUnit || null,
          mrp:
            input.subVariant?.mrp != null
              ? Number(input.subVariant.mrp)
              : input.variant?.mrp != null
                ? Number(input.variant.mrp)
                : input.product?.mrp != null
                  ? Number(input.product.mrp)
                  : null,
        },
      ]
    }

    orderTaxableAmount = round2(orderTaxableAmount)
    orderCgst = round2(orderCgst)
    orderSgst = round2(orderSgst)
    orderIgst = round2(orderIgst)

    const addressSnapshot = JSON.stringify({
      full_name: address.full_name,
      phone: address.phone,
      address_line1: address.address_line1,
      address_line2: address.address_line2,
      landmark: address.landmark,
      city: address.city,
      state: address.state,
      postal_code: address.postal_code,
      country: address.country,
      country_code: address.country_code,
    })

    const paymentStatus = input.paymentRecord ? 'paid' : 'unpaid'
    // A paid all-digital order is fulfilled at payment: access is granted below in this txn.
    const isGranted = !!input.paymentRecord && allDigital
    const orderStatus = isGranted ? 'granted' : input.paymentRecord ? placed : 'pending'

    // Lines whose product has no HSN take its category's default (nearest ancestor).
    const missingHsn = isGSTEnabled ? itemRows.filter(r => !r.hsn && r.productId).map(r => r.productId) : []
    if (missingHsn.length) {
      const res = await client.query<{ id: string; hsn: string | null }>(CATEGORY_HSN_SQL, [missingHsn])
      const byId = new Map((res?.rows ?? []).map(r => [r.id, r.hsn]))
      for (const r of itemRows) if (!r.hsn) r.hsn = byId.get(r.productId) ?? null
    }

    const orderResult = await client.query(
      `INSERT INTO orders (
        order_number, user_id, customer_email, customer_phone, customer_name,
        status, payment_status, subtotal, discount_amount, business_discount_amount,
        tax_amount, shipping_amount, total_amount,
        shipping_address_id, billing_address_id, notes,
        taxable_amount, cgst_amount, sgst_amount, igst_amount, is_igst,
        order_type, shipping_address_snapshot, billing_address_snapshot,
        estimated_delivery_date, cod_fee_amount,
        confirmed_at, delivered_at, granted_at, currency
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26,
        CASE WHEN $27::boolean THEN NOW() END, CASE WHEN $27::boolean THEN NOW() END, CASE WHEN $27::boolean THEN NOW() END, $28)
      RETURNING id, order_number, total_amount, status, currency`,
      [
        orderNumber,
        input.userId,
        input.user.email,
        input.user.phone,
        customerName,
        orderStatus,
        paymentStatus,
        subtotal,
        roundStoreMoney(input.appliedDiscount, currency),
        roundStoreMoney(input.businessDiscountAmount, currency),
        round2(input.taxAmount),
        money(input.shippingAmount),
        total,
        input.addressId,
        input.addressId,
        input.notes,
        isGSTEnabled ? orderTaxableAmount : 0,
        isGSTEnabled ? orderCgst : 0,
        isGSTEnabled ? orderSgst : 0,
        isGSTEnabled ? orderIgst : 0,
        isIGST,
        input.mode === 'buyNow' ? 'direct' : 'cart',
        addressSnapshot,
        addressSnapshot,
        estimatedDeliveryDate,
        roundStoreMoney(input.codFeeAmount, currency),
        isGranted,
        currency,
      ]
    )
    const created = orderResult.rows[0]
    if (input.delivery) await recordDeliverySpeed(client, created.id, input.delivery)
    await attachOrderAttribution(client, created.id, input.attribution ?? null, input.adsConsent ?? null)
    await attachMetaClickIds(client, created.id, input.metaClicks ?? null)

    // Selling-unit snapshot (unit, pieces per unit, total pieces) for packing, shipping, stock and adjustments: the unit
    // the line was priced by, so a payment that was open for one piece never hands out a box.
    const soldUnits = await sellingUnitsFor(
      itemRows.map(r => ({
        productId: r.productId,
        variantId: r.variantId,
        subVariantId: r.subVariantId,
        unit: r.buyMode,
      })),
      'piece'
    )
    const orderItemIds: string[] = []
    for (const [k, r] of itemRows.entries()) {
      const su = soldUnits[k]
      // When GST is off we charge the ex-GST price, so there is NO embedded tax
      // to strip — the per-item tax is 0, not a back-calculated amount.
      const taxAmt = r.gst ? r.gst.totalTax : 0
      const isDigital = digitalIds.has(r.productId)
      const inserted = await client.query(
        `INSERT INTO order_items (
          order_id, product_id, variant_id, sub_variant_id, product_name, product_sku, variant_name,
          quantity, unit_price, total_price, tax_amount, hsn_code, gst_rate,
          taxable_amount, cgst_amount, sgst_amount, igst_amount, buy_mode, buy_unit, mrp,
          is_digital, is_returnable, sold_unit, sold_unit_factor, base_quantity
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25)
        RETURNING id`,
        [
          created.id,
          r.productId,
          r.variantId,
          r.subVariantId,
          r.productName,
          r.productSku,
          r.variantName,
          r.qty,
          r.unitPrice,
          r.itemTotal,
          round2(taxAmt),
          r.hsn,
          isGSTEnabled ? r.gstRate : null,
          r.gst ? r.gst.taxableAmount : 0,
          r.gst ? r.gst.cgst : 0,
          r.gst ? r.gst.sgst : 0,
          r.gst ? r.gst.igst : 0,
          r.buyMode,
          r.buyUnit,
          r.mrp ?? null,
          isDigital,
          !isDigital,
          su.unit,
          su.factor,
          Number(r.qty) * su.factor,
        ]
      )
      orderItemIds.push(inserted.rows[0]?.id)
    }

    // Services / warranty: own lines with their own GST, added to the order's totals.
    const addonLines =
      input.mode === 'cart' ? await cartLineAddons(input.cartItems, isGSTEnabled) : [await buyNowAddons(input.item, isGSTEnabled)]
    const added = await insertOrderAddons(client, { orderId: created.id, orderItemIds, lines: addonLines, gstEnabled: isGSTEnabled, isIgst: isIGST })
    if (added.amount > 0) created.total_amount = String(roundStoreMoney(Number(created.total_amount) + added.amount, currency))
    const taxed = await taxOrder(client, created.id)
    if (taxed) Object.assign(created, taxed, { total_amount: String(taxed.total_amount) })
    await recordBuyerTaxId(client, created.id, input.user, storeCountry)

    if (input.mode === 'cart') {
      await client.query(`DELETE FROM cart_items WHERE user_id = $1 AND COALESCE(saved_for_later, FALSE) = FALSE`, [
        input.userId,
      ])
    }

    if (input.couponId && input.appliedDiscount > 0) {
      await client.query(
        `INSERT INTO coupon_usage (coupon_id, user_id, order_id, discount_amount) VALUES ($1, $2, $3, $4)`,
        [input.couponId, input.userId, created.id, roundStoreMoney(input.appliedDiscount, currency)]
      )
      await client.query(`UPDATE coupons SET times_used = times_used + 1 WHERE id = $1`, [input.couponId])
    }

    if (input.paymentRecord) {
      await client.query(
        `INSERT INTO payments (order_id, payment_method, payment_gateway, transaction_id, amount, status, gateway_response, vpa, currency)
         VALUES ($1, $5, $6, $2, $3, 'completed', $4, $7, $8)`,
        [
          created.id,
          input.paymentRecord.paymentId,
          // Smallest unit to the amount: paise read exactly as before, yen stay whole.
          fromMinorUnits(input.paymentRecord.amountPaise, moneyCurrency(currency)).toFixed(currencyDigits(moneyCurrency(currency))),
          JSON.stringify(
            input.paymentRecord.gatewayResponse ?? {
              razorpay_order_id: input.paymentRecord.gatewayOrderId,
              razorpay_payment_id: input.paymentRecord.paymentId,
              razorpay_signature: input.paymentRecord.signature,
            }
          ),
          input.paymentRecord.method ?? 'razorpay',
          input.paymentRecord.gateway ?? 'razorpay',
          input.paymentRecord.vpa ?? null,
          currency,
        ]
      )

      // Digital grant runs INSIDE this txn so an entitlement can't exist without the paid order.
      // No-op for an all-physical order (it only grants order_items.is_digital = TRUE lines).
      if (hasDigital) await grantOrderEntitlements(client, { orderId: created.id, userId: input.userId })
    }

    if (hooks?.inTransaction) await hooks.inTransaction(client, created)
    return created
  })
  // Paid: an order that came from a Google Ads click goes into the server-side conversion queue.
  if (input.paymentRecord) await queueAdsConversion(order.id, input.attribution ?? {})
  if (order.status === 'confirmed') void afterOrderPlaced(order.id)
  return order
}
