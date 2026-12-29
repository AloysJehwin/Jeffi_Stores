import { NextRequest, NextResponse } from 'next/server'
import { fail, readJson, studioOf, studioView } from '@controller/lib/site-studio/http'
import { confirmDesignPayment, createDesignOrder } from '@controller/lib/site-studio/design-payment'

export const dynamic = 'force-dynamic'

// Paying for the store's site design in Your site (lib/site-studio/design-payment.ts).
// POST { action: 'order', kind: 'ai' | 'theme', theme?, total? }: a Razorpay order for checkout. `total` is the price the
// owner was shown; when it is another one now (a coupon taken, given back or used meanwhile) it answers price_changed.
// Free with a coupon, the design is theirs at once: the session view, as after a payment.
// POST { action: 'verify', razorpay_order_id, razorpay_payment_id, razorpay_signature }: confirms it, and the AI's design
// starts building at once; answers the session view.
export async function POST(request: NextRequest) {
  const ctx = await studioOf(request)
  if (ctx instanceof NextResponse) return ctx
  const body = (await readJson(request)) ?? {}
  if (body.action === 'order') {
    const kind = body.kind === 'ai' || body.kind === 'theme' ? body.kind : null
    if (!kind) return fail('Unknown design.')
    const theme = kind === 'theme' && typeof body.theme === 'string' && /^[a-z0-9.-]{1,60}$/.test(body.theme) ? body.theme : undefined
    const total = typeof body.total === 'number' ? body.total : undefined
    try {
      const r = await createDesignOrder(ctx.owner.id, ctx.session, kind, theme, total)
      if (!r.ok) return fail(r.error, r.status, r.code ? { code: r.code } : undefined)
      if ('session' in r) return NextResponse.json(await studioView(r.session))
      const { ok: _ok, ...order } = r
      return NextResponse.json(order)
    } catch (e) {
      console.error('[studio] design order failed:', (e as Error)?.message)
      return fail('Payment could not be started. Try again.', 502, { code: 'order_failed' })
    }
  }
  if (body.action === 'verify') {
    const orderId = String(body.razorpay_order_id ?? '')
    const paymentId = String(body.razorpay_payment_id ?? '')
    const signature = String(body.razorpay_signature ?? '')
    if (!orderId || !paymentId || !signature) return fail('Missing payment fields.')
    const r = await confirmDesignPayment(ctx.owner.id, ctx.session, { orderId, paymentId, signature })
    if (!r.ok) return fail(r.error, r.status, r.code ? { code: r.code } : undefined)
    return NextResponse.json(await studioView(r.session))
  }
  return fail('Unknown action.')
}
