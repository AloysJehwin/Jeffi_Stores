import { NextRequest, NextResponse } from 'next/server'
import { queryOne } from '@/lib/shared/db'
import { stripeOffered } from '@/lib/payments/stripe/account'
import { safeReturnPath } from '@/lib/payments/stripe/checkout'
import { storeBaseUrlAsync } from '@/lib/catalog/brand'
import { withApiErrors } from '@storefront/lib/api-messages'

export const dynamic = 'force-dynamic'

// Where Stripe sends the shopper after paying. It makes nothing: the webhook makes the order (the shopper may never come
// back). It waits a few seconds for that order and opens it; if it isn't there yet, the orders list says it's on its way.

const WAIT_MS = 6000
const STEP_MS = 750

const orderOf = (sessionId: string) =>
  queryOne<{ order_id: string }>(
    `SELECT order_id FROM payments WHERE payment_gateway = 'stripe' AND gateway_response->>'stripe_checkout_session' = $1 LIMIT 1`,
    [sessionId]
  )

async function get(request: NextRequest) {
  if (!(await stripeOffered())) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const sp = request.nextUrl.searchParams
  const sessionId = sp.get('session_id') ?? ''
  const to = safeReturnPath(sp.get('to'), '/account/orders').replace(/\/$/, '')
  // The store's own address, as the success URL was built: never a host the request names.
  const base = await storeBaseUrlAsync()
  const go = (path: string) => NextResponse.redirect(new URL(path, base), 303)
  if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(sessionId)) return go(to)
  const until = Date.now() + WAIT_MS
  for (;;) {
    const row = await orderOf(sessionId)
    if (row) return go(`${to}/${encodeURIComponent(row.order_id)}`)
    if (Date.now() >= until) return go(`${to}?payment=processing`)
    await new Promise(r => setTimeout(r, STEP_MS))
  }
}

export const GET = withApiErrors(get)
