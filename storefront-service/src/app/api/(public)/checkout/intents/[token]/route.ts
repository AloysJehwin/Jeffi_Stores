import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAnyUser } from '@/lib/auth/jwt'
import { queryOne } from '@/lib/shared/db'
import { verifyIntent } from '@/lib/orders/checkout-intent'
import { resolveBuyNowItem, loadActiveCart, cartSubtotal, cartLineAddons, buyNowAddons } from '@/lib/orders/order-commit'
import { withCurrentPrices } from '@/lib/orders/cart-prices'
import { addonsTotal } from '@/lib/catalog/product-addons'
import { getBusinessDiscountMap } from '@/lib/catalog/business-discount'
import { getFeatureFlags } from '@/lib/catalog/site-controls'
import { roundStoreMoney } from '@/lib/orders/store-money'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { getPriorPrice } from '@/lib/catalog/prior-price'
import { shownPrior, type ShownPrior } from '@/lib/catalog/prior-price-shared'
import { buyNowRefusal } from '@storefront/lib/shopper-messages'
import { lineExtraDays, optionDelivery } from '@/lib/shipping/option-delivery'
import { unitScopeSql } from '@jeffi/api-contracts/src/selling-units'

interface ProductDisplay {
  name: string
  sku: string | null
  mrp: number | null
  gst_percentage: number | null
  brand_name: string | null
  category_id: string | null
  extra_delivery_days: number | null
  handling_days: number | null
  is_digital: boolean
  variant_name: string | null
  variant_sku: string | null
  variant_mrp: number | null
  sub_variant_name: string | null
  sub_variant_sku: string | null
  sub_variant_mrp: number | null
  variant_extra_days: number | null
  variant_extra_charge: string | null
  sub_variant_extra_days: number | null
  sub_variant_extra_charge: string | null
}

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const t = await getTranslations('checkout')
  const intent = await verifyIntent(token)
  if (!intent) return NextResponse.json({ error: t('errors.checkout.invalidIntent') }, { status: 400 })
  const { gstEnabled } = await getFeatureFlags()

  if (intent.mode === 'cart') {
    const auth = await authenticateAnyUser(req)
    if (!auth) return NextResponse.json({ error: t('errors.checkout.unauthorized') }, { status: 401 })
    if (intent.userId !== auth.userId) {
      return NextResponse.json({ error: t('errors.checkout.intentNotYours') }, { status: 403 })
    }
    const cart = await withCurrentPrices(auth.userId, await loadActiveCart(auth.userId), gstEnabled)
    if (cart.length === 0) return NextResponse.json({ error: t('errors.checkout.cartEmpty') }, { status: 400 })
    return NextResponse.json({
      mode: 'cart',
      itemCount: cart.length,
      subtotal: cartSubtotal(cart, gstEnabled),
      addonsTotal: addonsTotal(await cartLineAddons(cart, gstEnabled)),
      addressId: (intent as any).addressId ?? null,
      shippingCharge: (intent as any).shippingCharge ?? null,
    })
  }

  const resolved = await resolveBuyNowItem({
    productId: intent.productId,
    variantId: intent.variantId,
    subVariantId: intent.subVariantId,
    qty: intent.qty,
    buyMode: intent.buyMode,
    buyUnit: intent.buyUnit,
    checkQuantity: true,
    gstEnabled,
    addonIds: intent.addonIds ?? [],
  })
  if (!resolved.ok) return NextResponse.json({ error: await buyNowRefusal(resolved.error, t) }, { status: 400 })
  // Signed while the product was sold in another unit (by the piece): the order would refuse it too.
  if (resolved.item.buyMode !== intent.buyMode) return NextResponse.json({ error: t('errors.checkout.invalidIntent') }, { status: 400 })

  const display = await queryOne<ProductDisplay>(
    `SELECT
       p.name, p.sku, p.mrp::float AS mrp,
       p.gst_percentage::float AS gst_percentage,
       p.category_id,
       p.extra_delivery_days,
       p.handling_days,
       COALESCE(p.is_digital, FALSE) AS is_digital,
       b.name AS brand_name,
       pv.variant_name, pv.sku AS variant_sku, pv.mrp::float AS variant_mrp,
       psv.sub_variant_name, psv.sku AS sub_variant_sku, psv.mrp::float AS sub_variant_mrp,
       pv.extra_delivery_days AS variant_extra_days, pv.extra_delivery_charge AS variant_extra_charge,
       psv.extra_delivery_days AS sub_variant_extra_days, psv.extra_delivery_charge AS sub_variant_extra_charge
     FROM products p
     LEFT JOIN brands b ON b.id = p.brand_id
     LEFT JOIN product_variants pv ON pv.id = $2
     LEFT JOIN product_sub_variants psv ON psv.id = $3
     WHERE p.id = $1`,
    [resolved.item.productId, resolved.item.variantId ?? null, resolved.item.subVariantId ?? null]
  )

  const sku = display?.sub_variant_sku || display?.variant_sku || display?.sku || null
  const mrp = display?.sub_variant_mrp ?? display?.variant_mrp ?? display?.mrp ?? null
  const option = optionDelivery(
    { extra_delivery_days: display?.variant_extra_days, extra_delivery_charge: display?.variant_extra_charge },
    { extra_delivery_days: display?.sub_variant_extra_days, extra_delivery_charge: display?.sub_variant_extra_charge }
  )

  // Business discount and add-ons in the store's currency (whole yen in a JPY store), as the order takes them.
  const { currency } = await getStoreRegion()
  let businessDiscount = 0
  const auth = await authenticateAnyUser(req)
  if (auth && display?.category_id) {
    const bizMap = await getBusinessDiscountMap(auth.userId)
    const pct = bizMap[display.category_id] ?? 0
    if (pct > 0) {
      businessDiscount = roundStoreMoney((resolved.item.price * resolved.item.qty * pct) / 100, currency)
    }
  }

  // Rule 4(13): the prior price on the price's basis (GST flag, per buy unit, as resolveBuyNowItem prices it). Trade buyers see none.
  let prior: ShownPrior | null = null
  if (!(auth?.isBusiness === true || (!!auth && req.headers.get('x-auth-portal') === 'business'))) {
    const { productId, variantId, subVariantId, buyMode, price } = resolved.item
    const [raw, unit] = await Promise.all([
      getPriorPrice({ productId, variantId, subVariantId }),
      buyMode && buyMode !== 'unit'
        ? queryOne<{ factor: string | number }>(
            `SELECT pu.factor FROM product_units pu
              WHERE ${unitScopeSql('pu', '$1', '$3', '$4')} AND pu.unit = $2
              LIMIT 1`,
            [productId, buyMode, variantId ?? null, subVariantId ?? null]
          )
        : null,
    ])
    prior = shownPrior(raw, gstEnabled, price, Number(unit?.factor) || 1)
  }

  // Picked services / warranty, priced as checkout charges them (own lines, not in the item price).
  const addons = await buyNowAddons(resolved.item, gstEnabled)

  return NextResponse.json({
    mode: 'buyNow',
    productId: resolved.item.productId,
    variantId: resolved.item.variantId,
    subVariantId: resolved.item.subVariantId,
    qty: resolved.item.qty,
    buyMode: resolved.item.buyMode,
    buyUnit: resolved.item.buyUnit,
    price: resolved.item.price,
    productName: display?.name || '',
    variantName: display?.variant_name || null,
    subVariantName: display?.sub_variant_name || null,
    sku,
    mrp,
    prior,
    gstPercentage: display?.gst_percentage ?? null,
    brandName: display?.brand_name || null,
    extraDeliveryDays: lineExtraDays(display?.extra_delivery_days, option),
    optionExtraDays: option.extraDays,
    optionExtraCharge: option.extraCharge,
    handlingDays: display?.handling_days ?? null,
    isDigital: display?.is_digital ?? false,
    businessDiscount,
    addonIds: resolved.item.addonIds,
    addons,
    addonsTotal: addons.reduce((s, a) => roundStoreMoney(s + a.total, currency), 0),
  })
}
