import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { z } from 'zod'
import { authenticateAnyUser } from '@/lib/auth/jwt'
import { queryOne } from '@/lib/shared/db'
import { requestOrigin } from '@/lib/payments/return-origin'
import { currentStripeAccount } from '@/lib/payments/stripe/account'
import { startStripeCheckout } from '@/lib/payments/stripe/checkout'
import { StripeError } from '@/lib/payments/stripe/client'
import { withApiErrors } from '@storefront/lib/api-messages'

export const dynamic = 'force-dynamic'

// Opens Stripe's page for a signed checkout draft. The order is made by the webhook once Stripe says it is paid.
const Body = z.object({
  draftToken: z.string().min(1).max(4000),
  ordersPath: z.string().max(500).optional(),
  cancelPath: z.string().max(500).optional(),
  locale: z.string().max(10).optional(),
})

async function post(request: NextRequest) {
  const account = await currentStripeAccount()
  if (!account) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const t = await getTranslations('checkout.stripe.errors')
  const user = await authenticateAnyUser(request)
  if (!user) return NextResponse.json({ error: t('unauthorized') }, { status: 401 })
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: t('invalid_draft') }, { status: 400 })
  const email = (await queryOne<{ email: string | null }>(`SELECT email FROM users WHERE id = $1`, [user.userId]))?.email ?? null
  try {
    const r = await startStripeCheckout({
      account,
      draftToken: parsed.data.draftToken,
      userId: user.userId,
      email,
      origin: requestOrigin(request),
      ordersPath: parsed.data.ordersPath ?? '/account/orders',
      cancelPath: parsed.data.cancelPath ?? '/cart',
      locale: parsed.data.locale ?? null,
    })
    if (!r.ok) {
      // i18n-keys: checkout.stripe.errors.*
      return NextResponse.json({ error: r.message || t(r.code), code: r.code }, { status: r.status })
    }
    return NextResponse.json({ url: r.url })
  } catch (e) {
    if (e instanceof StripeError) {
      console.error('[stripe/checkout] Stripe refused the session', { status: e.status, code: e.code })
      return NextResponse.json({ error: t('unavailable'), code: 'stripe' }, { status: 502 })
    }
    throw e
  }
}

export const POST = withApiErrors(post)
