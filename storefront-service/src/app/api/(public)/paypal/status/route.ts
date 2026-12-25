import { NextResponse } from 'next/server'
import { currentPaypalAccount, paypalOffered } from '@/lib/payments/paypal/account'
import { withApiErrors } from '@storefront/lib/api-messages'

export const dynamic = 'force-dynamic'

// Whether checkout offers PayPal through the store's own account. 404 while the platform switch is off and for every
// Indian store, so nothing of PayPal shows there.
async function get() {
  if (!(await paypalOffered())) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({ available: !!(await currentPaypalAccount()) })
}

export const GET = withApiErrors(get)
