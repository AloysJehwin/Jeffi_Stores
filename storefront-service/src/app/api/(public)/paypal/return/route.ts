import { NextRequest, NextResponse } from 'next/server'
import { requestOrigin } from '@/lib/payments/return-origin'
import { safeReturnPath } from '@/lib/payments/online-checkout'
import { currentPaypalAccount, paypalOffered } from '@/lib/payments/paypal/account'
import { orderOfPaypal, settlePaypalOrder } from '@/lib/payments/paypal/capture'
import { resolveTenant } from '@/lib/tenancy/tenant-context'
import { withApiErrors } from '@storefront/lib/api-messages'

export const dynamic = 'force-dynamic'

// Where PayPal sends the shopper after approving. Approval is not payment: this captures (so does the webhook, and the
// order is made once). Paid: the order opens. Held by PayPal: the orders list says the payment is on its way. Declined:
// back to checkout, cart untouched.

const WAIT_MS = 6000
const STEP_MS = 750

async function get(request: NextRequest) {
  if (!(await paypalOffered())) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const sp = request.nextUrl.searchParams
  const orderId = sp.get('token') ?? ''
  const to = safeReturnPath(sp.get('to'), '/account/orders').replace(/\/$/, '')
  const back = safeReturnPath(sp.get('back'), '/cart')
  const base = requestOrigin(request)
  const go = (path: string) => NextResponse.redirect(new URL(path, base), 303)
  const flag = (path: string, v: string) => `${path}${path.includes('?') ? '&' : '?'}payment=${v}`
  const account = await currentPaypalAccount()
  if (!account || !/^[A-Z0-9]{5,36}$/.test(orderId)) return go(to)
  const t = await resolveTenant()
  const r = await settlePaypalOrder(orderId, { tenantId: account.tenantId, slug: t?.slug ?? null }, account).catch(e => {
    console.error('[paypal/return] capture failed', { orderId, error: String(e) })
    return { kind: 'ignored' as const }
  })
  if (r.kind === 'committed') return go(`${to}/${encodeURIComponent(r.orderId)}`)
  if (r.kind === 'declined') return go(flag(back, 'declined'))
  if (r.kind === 'pending' || r.kind === 'needs_action') return go(flag(to, 'processing'))
  // The webhook got there first, or is about to: wait a moment for its order.
  const until = Date.now() + WAIT_MS
  for (;;) {
    const row = await orderOfPaypal(orderId)
    if (row) return go(`${to}/${encodeURIComponent(row.order_id)}`)
    if (Date.now() >= until) return go(flag(to, 'processing'))
    await new Promise(res => setTimeout(res, STEP_MS))
  }
}

export const GET = withApiErrors(get)
