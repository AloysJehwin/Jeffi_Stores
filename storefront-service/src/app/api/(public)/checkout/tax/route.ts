import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { z } from 'zod'
import { authenticateAnyUser } from '@/lib/auth/jwt'
import { countryCodeFor } from '@/lib/shared/address-formats'
import { taxPreview } from '@/lib/tax/order-tax'
import { withApiErrors } from '@storefront/lib/api-messages'

export const dynamic = 'force-dynamic'

// The tax a checkout shows before the order exists. It charges nothing: the order works its own out from its rows, by
// the same rule (lib/tax). `null` for a store that charges no tax of its own, so for every Indian one.

const zAmount = z.number().min(0).max(1e12)
const schema = z.object({
  lines: z.array(z.object({ productId: z.string().uuid().nullish(), amount: zAmount })).min(1).max(200),
  discount: zAmount.default(0),
  business: zAmount.default(0),
  shipping: zAmount.default(0),
  country: z.string().max(80).nullish(),
  state: z.string().max(120).nullish(),
})

async function post(request: NextRequest) {
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    const t = await getTranslations('common.apiErrors')
    return NextResponse.json({ error: t('failed') }, { status: 400 })
  }
  const { lines, discount, business, shipping, country, state } = parsed.data
  const buyer = business > 0 ? await authenticateAnyUser(request) : null
  const tax = await taxPreview({
    lines,
    discount: discount + (buyer ? 0 : business),
    business: buyer ? { userId: buyer.userId, amount: business } : null,
    shipping,
    country: country ? countryCodeFor(country) : null,
    state,
  })
  return NextResponse.json({ tax })
}

export const POST = withApiErrors(post)
