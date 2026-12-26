import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { z } from 'zod'
import { authenticateAnyUser as authenticateUser } from '@/lib/auth/jwt'
import { resolveBuyNowItem, loadActiveCart } from '@/lib/orders/order-commit'
import { signIntent } from '@/lib/orders/checkout-intent'
import { getFeatureFlags } from '@/lib/catalog/site-controls'
import { parseBody, zUuid } from '@/lib/shared/validate'
import { buyNowMoqProblem, cartMoqProblem } from '@/lib/orders/moq-check'
import { savePackLines } from '@/lib/orders/cart-prices'
import { buyNowRefusal, shopperMessage } from '@storefront/lib/shopper-messages'
import { withApiErrors } from '@storefront/lib/api-messages'

// Business buyers (business session or portal) must meet each product's MOQ; retail never does.
const isBusinessBuyer = (req: NextRequest, auth: { isBusiness?: boolean } | null) =>
  !!auth && (auth.isBusiness === true || req.headers.get('x-auth-portal') === 'business')

const IntentSchema = z.object({
  mode: z.string().optional(),
  productId: zUuid.optional(),
  variantId: zUuid.nullish(),
  subVariantId: zUuid.nullish(),
  qty: z.number().positive().optional(),
  buyMode: z.string().nullish(),
  buyUnit: z.string().nullish(),
  addonIds: z.array(zUuid).max(40).nullish(),
  addressId: zUuid.optional(),
  shippingCharge: z.number().min(0).optional(),
})

export const dynamic = 'force-dynamic'

async function post(req: NextRequest) {
  const body = await req.json().catch(() => ({}))
  const parsed = parseBody(IntentSchema, body)
  if (!parsed.ok) return parsed.response
  const t = await getTranslations('checkout')
  const mode = parsed.data.mode === 'cart' ? 'cart' : 'buyNow'

  if (mode === 'cart') {
    const auth = await authenticateUser(req)
    if (!auth) return NextResponse.json({ error: t('errors.checkout.unauthorized') }, { status: 401 })
    const cart = await loadActiveCart(auth.userId)
    if (cart.length === 0) return NextResponse.json({ error: t('errors.checkout.cartEmpty') }, { status: 400 })
    // As packs before the checkout page opens: an order that finds pieces is refused once.
    await savePackLines(auth.userId)
    if (isBusinessBuyer(req, auth)) {
      const moq = await cartMoqProblem(auth.userId)
      if (moq) return NextResponse.json({ error: shopperMessage(moq, t), code: 'BELOW_MOQ' }, { status: 400 })
    }
    const token = await signIntent({
      mode: 'cart',
      userId: auth.userId,
      ...(parsed.data.addressId != null && { addressId: parsed.data.addressId }),
      ...(parsed.data.shippingCharge != null && { shippingCharge: parsed.data.shippingCharge }),
    })
    return NextResponse.json({ intent: token })
  }

  if (!parsed.data.productId || !parsed.data.qty) {
    return NextResponse.json({ error: t('errors.checkout.productAndQty') }, { status: 400 })
  }

  const { gstEnabled } = await getFeatureFlags()
  const resolved = await resolveBuyNowItem({
    productId: parsed.data.productId,
    variantId: parsed.data.variantId ?? null,
    subVariantId: parsed.data.subVariantId ?? null,
    qty: parsed.data.qty,
    buyMode: parsed.data.buyMode ?? undefined,
    buyUnit: parsed.data.buyUnit ?? null,
    checkStock: true,
    checkQuantity: true,
    gstEnabled,
    addonIds: parsed.data.addonIds ?? [],
  })
  if (!resolved.ok) return NextResponse.json({ error: await buyNowRefusal(resolved.error, t) }, { status: 400 })
  if (isBusinessBuyer(req, await authenticateUser(req))) {
    const moq = await buyNowMoqProblem({
      productId: resolved.item.productId,
      variantId: resolved.item.variantId ?? null,
      subVariantId: resolved.item.subVariantId ?? null,
      qty: Number(resolved.item.qty),
      buyUnit: resolved.item.buyUnit ?? null,
    })
    if (moq) return NextResponse.json({ error: shopperMessage(moq, t), code: 'BELOW_MOQ' }, { status: 400 })
  }

  const token = await signIntent({
    mode: 'buyNow',
    productId: resolved.item.productId,
    variantId: resolved.item.variantId,
    subVariantId: resolved.item.subVariantId,
    qty: resolved.item.qty,
    buyMode: resolved.item.buyMode as 'unit' | 'weight' | 'length',
    buyUnit: resolved.item.buyUnit,
    addonIds: resolved.item.addonIds,
  })

  return NextResponse.json({ intent: token })
}

export const POST = withApiErrors(post)
