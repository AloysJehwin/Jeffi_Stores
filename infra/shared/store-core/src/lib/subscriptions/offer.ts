import 'server-only'
import { platformBrandName } from '@/lib/catalog/brand'
import { queryOne } from '@/lib/shared/db'
import { round2 } from '@/lib/catalog/gst'
import { boughtUnit, type SoldUnit } from '@/lib/catalog/bought-unit'
import { buyableQuantity, type SellingUnit } from '@/lib/catalog/selling-unit'
import { sellingUnitPrice } from '@jeffi/api-contracts/src/selling-units'
import { getFeatureFlags, getStoreIdentity } from '@/lib/catalog/site-controls'
import { resolveBuyNowItem, quoteShipping, loadAddress } from '@/lib/orders/order-commit'
import { getRazorpayInstanceFor } from '@/lib/payments/razorpay'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import {
  INTERVAL_SPEC,
  MAX_CYCLE_AMOUNT_INR,
  SUBSCRIPTION_INTERVAL_LABELS,
  isSubscriptionInterval,
  normalizeCycleCount,
  type SubscriptionInterval,
} from './intervals'
import { pickSubscriptionPrice } from './sellable'
import { moneyText } from '@/lib/orders/store-money'
import { RAZORPAY_CURRENCY } from '@/lib/payments/razorpay-currency'
import { SubscriptionError } from './types'

export const MAX_SUBSCRIPTION_QTY = 10

export interface OfferInput {
  userId: string
  productId: string
  variantId?: string | null
  subVariantId?: string | null
  interval: unknown
  quantity: unknown
  addressId?: string | null
  /** The pack the page named beside its price. */
  buyUnit?: string | null
}

export interface SubscriptionProduct {
  id: string
  name: string
  slug: string
  is_active: boolean
  is_digital: boolean
  is_subscription: boolean
  subscription_intervals: string[] | null
  subscription_price: string | number | null
  subscription_price_ex_gst: string | number | null
  subscription_prices: Record<string, unknown> | null
  subscription_total_cycles: number | null
  subscription_min_cycles: number | null
  gst_percentage: string | number | null
  hsn_code: string | null
}

export interface SubscriptionOffer {
  product: SubscriptionProduct
  variantId: string | null
  subVariantId: string | null
  interval: SubscriptionInterval
  intervalLabel: string
  /** Fixed number of charges, or null = until cancelled. */
  totalCycles: number | null
  /** Razorpay total_count: totalCycles, else the interval's default cap. */
  totalCount: number
  minCycles: number | null
  /** The pack that the product page sells; prices and quantity count it. Null = single pieces. */
  unit: SoldUnit | null
  /** What a shopper can choose from per cycle. */
  quantities: number[]
  quantity: number
  unitPrice: number
  /** Per-unit price for every interval the product offers (same GST basis as unitPrice). */
  intervalPrices: Partial<Record<SubscriptionInterval, number>>
  oneTimePrice: number
  unitPriceExGst: number
  gstRate: number
  shipping: number
  amount: number
  amountPaise: number
  isDigital: boolean
  address: Record<string, any> | null
  collectingAccount: 'platform' | 'own'
  merchantLabel: string
  tenantId: string | null
  rzp: Awaited<ReturnType<typeof getRazorpayInstanceFor>>
}

export function snapshotAddress(a: Record<string, any>) {
  return {
    full_name: a.full_name,
    phone: a.phone,
    address_line1: a.address_line1,
    address_line2: a.address_line2,
    landmark: a.landmark,
    city: a.city,
    state: a.state,
    postal_code: a.postal_code,
    country: a.country,
  }
}

export function assertIndianAddress(a: Record<string, any>) {
  const c = String(a.country ?? '').trim()
  if (c && !/^(india|in|ind)$/i.test(c)) throw new SubscriptionError('Subscriptions are available in India only')
}

/** Whole numbers up to MAX_SUBSCRIPTION_QTY; of a pack those its least, step and most allow, and its least when that is more. */
export function quantitiesPerCycle(unit: SellingUnit | null): number[] {
  const upTo = Array.from({ length: MAX_SUBSCRIPTION_QTY }, (_, i) => i + 1)
  if (!unit) return upTo
  const sold = (n: number) => buyableQuantity(n, unit) === n && (unit.max_qty == null || n <= unit.max_qty)
  const fit = upTo.filter(sold)
  return fit.length ? fit : [buyableQuantity(1, unit)].filter(n => Number.isInteger(n) && sold(n))
}

/** The page has to have named the pack it is charged for: one that was open since before it was sold that way showed another sum. */
export function assertPackShown(offer: SubscriptionOffer, input: OfferInput) {
  if (offer.unit && offer.unit.unit !== input.buyUnit) {
    throw new SubscriptionError('Cart changed since checkout was started. Please review and try again.', 409)
  }
}

/** Price, interval and collecting account come ONLY from the product row — never the client. */
export async function deriveSubscriptionOffer(input: OfferInput): Promise<SubscriptionOffer> {
  const flags = await getFeatureFlags()
  if (!flags.subscriptionsEnabled) throw new SubscriptionError('Subscriptions are not available')

  const product = await queryOne<SubscriptionProduct>(
    `SELECT id, name, slug, is_active, is_digital, is_subscription, subscription_intervals,
            subscription_price, subscription_price_ex_gst, subscription_prices, subscription_total_cycles, subscription_min_cycles,
            gst_percentage, hsn_code
       FROM products WHERE id = $1`,
    [input.productId]
  )
  if (!product || !product.is_active) throw new SubscriptionError('Product not found', 404)
  if (!product.is_subscription) throw new SubscriptionError('This product is not available on subscription')
  if (product.is_digital && !flags.digitalProductsEnabled) throw new SubscriptionError('This product is not available')

  if (!isSubscriptionInterval(input.interval) || !(product.subscription_intervals ?? []).includes(input.interval)) {
    throw new SubscriptionError('This subscription interval is not available for this product')
  }
  const interval = input.interval
  const capCount = INTERVAL_SPEC[interval].totalCount
  const fixed = normalizeCycleCount(product.subscription_total_cycles)
  const totalCycles = fixed != null ? Math.min(fixed, capCount) : null
  const totalCount = totalCycles ?? capCount
  const min = normalizeCycleCount(product.subscription_min_cycles)
  const minCycles = min != null ? Math.min(min, totalCount) : null

  const isDigital = product.is_digital === true
  const rawQty = Number(input.quantity ?? 1)
  const variantId = input.variantId || null
  const subVariantId = input.subVariantId || null
  const unit = isDigital ? null : (await boughtUnit({ productId: product.id, variantId, subVariantId })).unit
  const quantities = quantitiesPerCycle(unit)
  if (!quantities.length) throw new SubscriptionError('This product is not available on subscription')
  const most = Math.max(MAX_SUBSCRIPTION_QTY, ...quantities)
  if (!Number.isInteger(rawQty) || rawQty < 1 || rawQty > most) throw new SubscriptionError(`Quantity must be between 1 and ${most}`)
  const quantity = isDigital ? 1 : (quantities.find(n => n >= rawQty) ?? quantities[quantities.length - 1])

  const sellable = await queryOne<{
    has_variants: boolean
    variant_has_subs: boolean
    variant_sub_price: string | number | null
    sub_variant_sub_price: string | number | null
    variant_sub_prices: Record<string, unknown> | null
    sub_variant_sub_prices: Record<string, unknown> | null
  }>(
    `SELECT EXISTS (SELECT 1 FROM product_variants WHERE product_id = $1 AND is_active = TRUE) AS has_variants,
            EXISTS (SELECT 1 FROM product_sub_variants
                     WHERE product_id = $1 AND variant_id = $2::uuid AND is_active = TRUE) AS variant_has_subs,
            (SELECT subscription_price FROM product_variants WHERE id = $2::uuid AND product_id = $1) AS variant_sub_price,
            (SELECT subscription_price FROM product_sub_variants WHERE id = $3::uuid AND product_id = $1) AS sub_variant_sub_price,
            (SELECT subscription_prices FROM product_variants WHERE id = $2::uuid AND product_id = $1) AS variant_sub_prices,
            (SELECT subscription_prices FROM product_sub_variants WHERE id = $3::uuid AND product_id = $1) AS sub_variant_sub_prices`,
    [product.id, variantId, subVariantId]
  )
  if (sellable?.has_variants && !variantId) throw new SubscriptionError('Choose an option to subscribe')
  if (sellable?.variant_has_subs && !subVariantId) throw new SubscriptionError('Choose an option to subscribe')

  const resolved = await resolveBuyNowItem({
    productId: product.id,
    variantId,
    subVariantId,
    qty: quantity,
    gstEnabled: flags.gstEnabled,
  })
  if (!resolved.ok) throw new SubscriptionError(resolved.error)

  const gstRate = Number(product.gst_percentage ?? 0)
  const oneTimePrice = round2(resolved.item.price)
  const [prices, legacy] = subVariantId
    ? [sellable?.sub_variant_sub_prices, sellable?.sub_variant_sub_price]
    : variantId
      ? [sellable?.variant_sub_prices, sellable?.variant_sub_price]
      : [product.subscription_prices, product.subscription_price]
  // Subscription prices are GST-inclusive and for one piece, like `price`; GST off charges the ex-GST value.
  const priceFor = (iv: SubscriptionInterval) => {
    const p = pickSubscriptionPrice(prices, legacy, iv)
    return p != null ? round2(sellingUnitPrice(flags.gstEnabled ? p : p / (1 + gstRate / 100), unit?.factor)) : oneTimePrice
  }
  const intervalPrices: Partial<Record<SubscriptionInterval, number>> = {}
  for (const iv of product.subscription_intervals ?? []) if (isSubscriptionInterval(iv)) intervalPrices[iv] = priceFor(iv)
  const unitPrice = priceFor(interval)
  const unitPriceExGst = flags.gstEnabled ? round2(unitPrice / (1 + gstRate / 100)) : unitPrice

  let address: Record<string, any> | null = null
  if (input.addressId) {
    address = await loadAddress(input.userId, input.addressId)
    if (!address) throw new SubscriptionError('Address not found', 404)
    assertIndianAddress(address)
  }

  const subtotal = round2(unitPrice * quantity)
  let shipping = 0
  if (!isDigital && address) {
    const q = await quoteShipping({
      destinationPin: String(address.postal_code ?? ''),
      items: [{ productId: product.id, variantId, subVariantId, quantity, buyUnit: unit?.unit ?? null }],
      subtotal,
    })
    shipping = q.shipping
  }

  const amount = round2(subtotal + shipping)
  if (amount > MAX_CYCLE_AMOUNT_INR) {
    throw new SubscriptionError(`Subscriptions are limited to ${moneyText(MAX_CYCLE_AMOUNT_INR, RAZORPAY_CURRENCY, {})} per cycle`)
  }

  const tenantId = await resolveTenantId()
  const rzp = await getRazorpayInstanceFor(tenantId ?? undefined)
  const collectingAccount = rzp.creds.isOwn ? 'own' : 'platform'
  const merchantLabel = collectingAccount === 'platform' ? platformBrandName() : (await getStoreIdentity()).name

  return {
    product,
    variantId: resolved.item.variantId,
    subVariantId: resolved.item.subVariantId,
    interval,
    intervalLabel: SUBSCRIPTION_INTERVAL_LABELS[interval],
    totalCycles,
    totalCount,
    minCycles,
    unit,
    quantities: isDigital ? [1] : quantities,
    quantity,
    unitPrice,
    intervalPrices,
    oneTimePrice,
    unitPriceExGst,
    gstRate,
    shipping,
    amount,
    amountPaise: Math.round(amount * 100),
    isDigital,
    address,
    collectingAccount,
    merchantLabel,
    tenantId,
    rzp,
  }
}

export function intervalSpec(interval: SubscriptionInterval) {
  return INTERVAL_SPEC[interval]
}
