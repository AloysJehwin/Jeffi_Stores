import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { z } from 'zod'
import { parseBody, zIndianPin, zCurrency } from '@/lib/shared/validate'
import { computeShippingRate } from '@/lib/shipping/shipping-rate'
import { withApiErrors } from '@storefront/lib/api-messages'

const postSchema = z.object({
  destinationPin: zIndianPin,
  cartItems: z.array(z.unknown()).min(1, 'cartItems must have at least one item'),
  subtotal: zCurrency.optional(),
})

async function post(request: NextRequest) {
  const t = await getTranslations('checkout')
  try {
    const { destinationPin, cartItems, subtotal, isCod } = await request.json()

    if (!destinationPin || !/^\d{6}$/.test(destinationPin)) {
      return NextResponse.json({ error: t('errors.shipping.invalidDestination') }, { status: 400 })
    }

    const parsed = parseBody(postSchema, { destinationPin, cartItems, subtotal })
    if (!parsed.ok) return parsed.response

    const result = await computeShippingRate({ destinationPin, cartItems, subtotal, isCod })
    return NextResponse.json(result)
  } catch (err) {
    if (err instanceof Error && err.message === 'No valid cart items') {
      return NextResponse.json({ error: t('errors.shipping.noItems') }, { status: 400 })
    }
    return NextResponse.json({ error: t('errors.checkout.serverError') }, { status: 500 })
  }
}

export const POST = withApiErrors(post)
