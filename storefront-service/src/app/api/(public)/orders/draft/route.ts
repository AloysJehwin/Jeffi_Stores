import { NextRequest, NextResponse } from 'next/server'
import { getLocale, getTranslations } from 'next-intl/server'
import { formatMoney } from '@jeffi/i18n'
import { z } from 'zod'
import { authenticateAnyUser as authenticateUser } from '@/lib/auth/jwt'
import { queryOne } from '@/lib/shared/db'
import { roundStoreLine, roundStoreMoney } from '@/lib/orders/store-money'
import {
  loadActiveCart,
  cartSubtotal,
  cartLineUnitPrice,
  cartItemsForHash,
  validateCouponForUser,
  loadAddress,
  getMinOrderAmount,
  findExistingUnpaidRazorpayOrder,
  resolveBuyNowItem,
  quoteShipping,
  cartLineAddons,
  buyNowAddons,
} from '@/lib/orders/order-commit'
import { addonsTotal } from '@/lib/catalog/product-addons'
import { signDraftToken, hashCartItems } from '@/lib/orders/order-draft'
import { getBusinessDiscountMap } from '@/lib/catalog/business-discount'
import { verifyIntent } from '@/lib/orders/checkout-intent'
import { getFeatureFlags } from '@/lib/catalog/site-controls'
import { parseBody, zUuid } from '@/lib/shared/validate'
import { buyNowRefusal, shopperMessage } from '@storefront/lib/shopper-messages'
import { cartLimitError } from '@/lib/orders/cart-limit'
import { refreshCartPrices } from '@/lib/orders/cart-prices'
import { withApiErrors } from '@storefront/lib/api-messages'
import { sameDayForOrder } from '@/lib/shipping/same-day'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { keepPageLocale } from '@/lib/i18n/page-locale'
import { addressCountryCode } from '@/lib/shared/address-formats'
import { ShippingRefused } from '@/lib/shipping/zones'

const DraftSchema = z.object({
  addressId: zUuid,
  mode: z.string().nullish(),
  intent: z.string().nullish(),
  item: z.any().optional(),
  couponId: z.string().nullish(),
  notes: z.string().nullish(),
  deliverySpeed: z.enum(['standard', 'same_day', 'next_day']).nullish(),
})

export const dynamic = 'force-dynamic'

async function post(req: NextRequest) {
  const t = await getTranslations('checkout')
  const authUser = await authenticateUser(req)
  if (!authUser) return NextResponse.json({ error: t('errors.checkout.unauthorized') }, { status: 401 })

  const body = await req.json().catch(() => ({}))
  const parsed = parseBody(DraftSchema, body)
  if (!parsed.ok) return parsed.response
  let mode: 'cart' | 'buyNow' = parsed.data.mode === 'buyNow' ? 'buyNow' : 'cart'
  let resolvedIntent: Awaited<ReturnType<typeof verifyIntent>> = null
  if (parsed.data.intent) {
    resolvedIntent = await verifyIntent(parsed.data.intent)
    if (!resolvedIntent) return NextResponse.json({ error: t('errors.checkout.invalidIntent') }, { status: 400 })
    mode = resolvedIntent.mode === 'cart' ? 'cart' : 'buyNow'
    if (resolvedIntent.mode === 'cart' && resolvedIntent.userId !== authUser.userId) {
      return NextResponse.json({ error: t('errors.checkout.intentNotYours') }, { status: 403 })
    }
  }
  const addressId = parsed.data.addressId
  const couponId = parsed.data.couponId ?? null
  const isCod = false
  const notes = parsed.data.notes ? parsed.data.notes.trim().slice(0, 1000) : null

  if (!addressId) return NextResponse.json({ error: t('errors.order.addressRequired') }, { status: 400 })

  const address = await loadAddress(authUser.userId, addressId)
  if (!address) return NextResponse.json({ error: t('errors.order.addressNotFound') }, { status: 404 })

  const existing = await findExistingUnpaidRazorpayOrder(authUser.userId)
  if (existing) {
    return NextResponse.json(
      {
        error: t('errors.order.unpaid'),
        existingOrderId: existing.id,
        existingOrderNumber: existing.order_number,
      },
      { status: 409 }
    )
  }

  let subtotal = 0
  let cartHash: string | null = null
  let cartItemIds: string[] | null = null
  let buyNowItem: any = null
  let businessDiscountAmount = 0
  // Digital lines never ship: they are left out of the shipping quote and the free-shipping subtotal.
  let shippingItems: { productId: string; variantId: string | null; subVariantId: string | null; quantity: number; buyUnit: string | null }[] =
    []
  let physicalSubtotal = 0
  // Services / warranty: own charged lines, outside the goods subtotal (coupons, minimum order, free shipping).
  let addonsAmount = 0
  const { gstEnabled } = await getFeatureFlags()
  // Amounts are in the store's currency: INR keeps its sums, other currencies round at their minor unit (whole yen).
  const { currency, isIndia, country: storeCountry } = await getStoreRegion()
  const money = (n: number) => roundStoreLine(n, currency)

  if (mode === 'cart') {
    // What is charged is what the page showed: one opened while a line was a piece is told once, and starts again.
    const madePacks = await refreshCartPrices(authUser.userId, gstEnabled)
    if (madePacks) return NextResponse.json({ error: t('errors.payment.cartChanged'), code: 'CART_CHANGED' }, { status: 409 })
    const cart = await loadActiveCart(authUser.userId)
    if (cart.length === 0) return NextResponse.json({ error: t('errors.checkout.cartEmpty') }, { status: 400 })
    const gone = cart.filter(c => c.option_holds === false).map(c => c.products?.name || t('errors.order.unknownItem'))
    if (gone.length) return NextResponse.json({ error: t('errors.order.itemsUnavailable', { products: gone.join(', ') }) }, { status: 422 })
    const limitError = await cartLimitError(cart)
    if (limitError) return NextResponse.json({ error: shopperMessage(limitError, t) }, { status: 409 })
    subtotal = cartSubtotal(cart, gstEnabled)
    cartHash = hashCartItems(cartItemsForHash(cart))
    addonsAmount = addonsTotal(await cartLineAddons(cart, gstEnabled))
    cartItemIds = cart.map(c => `${c.product_id}:${c.variant_id || ''}:${c.sub_variant_id || ''}:${c.buy_mode}`)
    const physical = cart.filter(c => !c.products?.is_digital)
    physicalSubtotal = cartSubtotal(physical, gstEnabled)
    shippingItems = physical.map(c => ({
      productId: c.product_id,
      variantId: c.variant_id,
      subVariantId: c.sub_variant_id,
      quantity: Number(c.quantity),
      buyUnit: c.buy_unit,
    }))

    const discountMap = await getBusinessDiscountMap(authUser.userId)
    if (Object.keys(discountMap).length > 0) {
      for (const item of cart) {
        const catId = item.products.category_id
        const pct = catId ? (discountMap[catId] ?? 0) : 0
        if (pct > 0) {
          const linePrice = cartLineUnitPrice(item, gstEnabled, currency)
          businessDiscountAmount += (linePrice * Number(item.quantity) * pct) / 100
        }
      }
      businessDiscountAmount = roundStoreMoney(businessDiscountAmount, currency)
    }
  } else {
    let resolveInput: {
      productId: string
      variantId: string | null
      subVariantId: string | null
      qty: number
      buyMode?: string
      buyUnit?: string | null
      addonIds?: string[]
    } | null = null
    if (resolvedIntent && resolvedIntent.mode === 'buyNow') {
      resolveInput = {
        productId: resolvedIntent.productId,
        variantId: resolvedIntent.variantId,
        subVariantId: resolvedIntent.subVariantId,
        qty: resolvedIntent.qty,
        buyMode: resolvedIntent.buyMode,
        buyUnit: resolvedIntent.buyUnit,
        addonIds: resolvedIntent.addonIds ?? [],
      }
    } else {
      const item = body.item
      if (!item || !item.productId || !item.qty) {
        return NextResponse.json({ error: t('errors.order.itemRequiredBuyNow') }, { status: 400 })
      }
      resolveInput = {
        productId: String(item.productId),
        variantId: item.variantId || null,
        subVariantId: item.subVariantId || null,
        qty: Number(item.qty),
        buyMode: item.buyMode,
        buyUnit: item.buyUnit,
        addonIds: Array.isArray(item.addonIds) ? item.addonIds.map(String) : [],
      }
    }
    const resolved = await resolveBuyNowItem({ ...resolveInput, checkQuantity: true, gstEnabled })
    if (!resolved.ok) return NextResponse.json({ error: await buyNowRefusal(resolved.error, t) }, { status: 400 })
    if (resolveInput.buyMode && resolveInput.buyMode !== resolved.item.buyMode) {
      return NextResponse.json({ error: t('errors.payment.cartChanged'), code: 'CART_CHANGED' }, { status: 409 })
    }
    subtotal = roundStoreMoney(resolved.item.price * resolved.item.qty, currency)
    buyNowItem = resolved.item
    addonsAmount = addonsTotal([await buyNowAddons(resolved.item, gstEnabled)])
    if (!resolved.item.isDigital) {
      physicalSubtotal = subtotal
      shippingItems = [
        {
          productId: resolved.item.productId,
          variantId: resolved.item.variantId,
          subVariantId: resolved.item.subVariantId,
          quantity: resolved.item.qty,
          buyUnit: resolved.item.buyUnit,
        },
      ]
    }

    const productRow = await queryOne<{ category_id: string | null }>(
      `SELECT category_id FROM products WHERE id = $1`,
      [resolved.item.productId]
    )
    if (productRow?.category_id) {
      const discountMap = await getBusinessDiscountMap(authUser.userId)
      const pct = discountMap[productRow.category_id] ?? 0
      if (pct > 0) {
        businessDiscountAmount = roundStoreMoney((resolved.item.price * resolved.item.qty * pct) / 100, currency)
      }
    }
  }

  // Outside India the store's zones decide the address, one without a postcode too, and their price is final: an
  // address they don't take is refused here, before any payment.
  let quote = { shipping: 0, codFee: 0 }
  if (shippingItems.length > 0 && (address.postal_code || !isIndia)) {
    try {
      quote = await quoteShipping({
        destinationPin: String(address.postal_code ?? ''),
        country: addressCountryCode(address, storeCountry),
        items: shippingItems,
        subtotal: physicalSubtotal,
        isCod,
      })
    } catch (err) {
      if (!(err instanceof ShippingRefused)) throw err
      const error =
        err.reason === 'weight' ? t('zones.tooHeavy') : err.reason === 'area' ? t('zones.areaNotServed') : t('zones.countryNotServed')
      return NextResponse.json({ error, unserviceable: true }, { status: 422 })
    }
  }
  // Same-day is checked now and promised as quoted: payment follows within the draft's life.
  const sameDay = await sameDayForOrder(parsed.data.deliverySpeed, String(address.postal_code ?? ''), shippingItems, isCod)
  if (sameDay && !sameDay.available) {
    return NextResponse.json({ error: t('errors.order.sameDayUnavailable'), sameDayUnavailable: true }, { status: 409 })
  }
  const shippingAmount = sameDay?.available ? sameDay.charge : quote.shipping
  const codFeeAmount = isCod ? quote.codFee : 0

  const minOrder = await getMinOrderAmount()
  if (minOrder > 0 && subtotal < minOrder) {
    const amount = formatMoney(minOrder, { currency, fractionDigits: Number.isInteger(minOrder) ? 0 : 2, locale: await getLocale().catch(() => undefined) })
    return NextResponse.json({ error: t('errors.order.minOrder', { amount }) }, { status: 400 })
  }

  let appliedDiscount = 0
  if (couponId) {
    const result = await validateCouponForUser({ couponId, userId: authUser.userId, subtotal })
    if (result.ok) appliedDiscount = result.appliedDiscount
  }

  const total = money(
    Math.max(0, subtotal - money(appliedDiscount) - money(businessDiscountAmount) + money(shippingAmount) + money(codFeeAmount) + money(addonsAmount))
  )

  // The order and its first mail follow the payment, where no page is left to read the language from.
  await keepPageLocale(authUser.userId, req)
  const draftToken = await signDraftToken({
    userId: authUser.userId,
    mode,
    addressId,
    couponId,
    shippingAmount,
    codFeeAmount,
    cartHash,
    cartItemIds,
    buyNowItem,
    notes,
    paymentMethod: 'razorpay',
    businessDiscountAmount,
    delivery: sameDay?.available ? { speed: sameDay.speed, promiseAt: sameDay.promiseAt, warehouseId: sameDay.warehouseId } : null,
  })

  return NextResponse.json({
    draftToken,
    total,
    subtotal,
    appliedDiscount,
    businessDiscountAmount,
    shippingAmount,
    codFeeAmount,
    addonsAmount,
  })
}

export const POST = withApiErrors(post)
