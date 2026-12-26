import { NextResponse } from 'next/server'
import { currentStripeAccount, stripeOffered } from '@/lib/payments/stripe/account'
import { withApiErrors } from '@storefront/lib/api-messages'

export const dynamic = 'force-dynamic'

// Whether checkout offers card payment through the store's own Stripe account. 404 while the platform switch is off and
// for every Indian store, so nothing of Stripe shows there.
async function get() {
  if (!(await stripeOffered())) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({ available: !!(await currentStripeAccount()) })
}

export const GET = withApiErrors(get)
