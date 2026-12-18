import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { z } from 'zod'
import { parseBody, zIndianPin } from '@/lib/shared/validate'
import { quoteSameDay } from '@/lib/shipping/same-day'
import { withApiErrors } from '@storefront/lib/api-messages'

// Whether checkout can offer fast (same-day or next-day) delivery to this pincode right now, its price and its promise.
// Public like /api/shipping/rate: it reveals no more than the rate does.

const schema = z.object({
  destinationPin: zIndianPin,
  cartItems: z
    .array(
      z.object({
        productId: z.string().uuid(),
        variantId: z.string().uuid().nullish(),
        subVariantId: z.string().uuid().nullish(),
        quantity: z.number().positive().max(100000),
        buyUnit: z.string().max(40).nullish(),
      })
    )
    .min(1)
    .max(200),
  isCod: z.boolean().optional(),
})

async function post(request: NextRequest) {
  const t = await getTranslations('checkout')
  const body = await request.json().catch(() => null)
  if (!body) return NextResponse.json({ error: t('errors.shipping.noItems') }, { status: 400 })
  const parsed = parseBody(schema, body)
  if (!parsed.ok) return parsed.response
  const q = await quoteSameDay(parsed.data)
  if (!q.available) return NextResponse.json({ available: false, reason: q.reason })
  return NextResponse.json({ available: true, speed: q.speed, charge: q.charge, promiseAt: q.promiseAt, cutoffAt: q.cutoffAt })
}

export const POST = withApiErrors(post)
