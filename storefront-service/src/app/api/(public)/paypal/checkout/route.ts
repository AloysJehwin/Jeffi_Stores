import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { z } from 'zod'
import { authenticateAnyUser } from '@/lib/auth/jwt'
import { requestOrigin } from '@/lib/payments/return-origin'
import { currentPaypalAccount } from '@/lib/payments/paypal/account'
import { startPaypalCheckout } from '@/lib/payments/paypal/checkout'
import { PaypalError } from '@/lib/payments/paypal/client'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { withApiErrors } from '@storefront/lib/api-messages'

export const dynamic = 'force-dynamic'

// Opens PayPal's page for a signed checkout draft. The payment is taken when the shopper comes back, or by the webhook.
const Body = z.object({
  draftToken: z.string().min(1).max(4000),
  ordersPath: z.string().max(500).optional(),
  cancelPath: z.string().max(500).optional(),
  locale: z.string().max(10).optional(),
})

async function post(request: NextRequest) {
  const account = await currentPaypalAccount()
  if (!account) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const t = await getTranslations('checkout.paypal.errors')
  const user = await authenticateAnyUser(request)
  if (!user) return NextResponse.json({ error: t('unauthorized') }, { status: 401 })
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: t('invalid_draft') }, { status: 400 })
  try {
    const r = await startPaypalCheckout({
      account,
      draftToken: parsed.data.draftToken,
      userId: user.userId,
      origin: requestOrigin(request),
      ordersPath: parsed.data.ordersPath ?? '/account/orders',
      cancelPath: parsed.data.cancelPath ?? '/cart',
      locale: parsed.data.locale ?? null,
      country: (await getStoreRegion()).country,
    })
    if (!r.ok) {
      // i18n-keys: checkout.paypal.errors.*
      return NextResponse.json({ error: r.message || t(r.code), code: r.code }, { status: r.status })
    }
    return NextResponse.json({ url: r.url })
  } catch (e) {
    if (e instanceof PaypalError) {
      console.error('[paypal/checkout] PayPal refused the order', { status: e.status, issue: e.issue, debugId: e.debugId })
      return NextResponse.json({ error: t('unavailable'), code: 'paypal' }, { status: 502 })
    }
    throw e
  }
}

export const POST = withApiErrors(post)
