import { NextRequest, NextResponse } from 'next/server'
import { requireController } from '@/lib/controller-auth/gate'
import { couponTakers, deleteCoupon, getCoupon, setCouponStatus, updateCoupon } from '@controller/lib/platform-coupons/admin'
import { COUPON_STATUSES } from '@controller/lib/platform-coupons/types'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
type Ctx = { params: Promise<{ id: string }> }

const notFound = () => NextResponse.json({ error: 'No such coupon', problem: 'gone' }, { status: 404 })
const failed = (what: string, e: unknown) => {
  console.error(`[coupons] ${what} failed:`, e)
  return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
}

function answer(r: Awaited<ReturnType<typeof updateCoupon>>) {
  if (r.ok) return NextResponse.json({ coupon: r.coupon })
  const { ok: _ok, status, ...why } = r
  return NextResponse.json(why, { status })
}

// GET → { coupon, takers }.
export async function GET(req: NextRequest, { params }: Ctx) {
  const me = await requireController(req, 'marketing:read')
  if (me instanceof NextResponse) return me
  const { id } = await params
  if (!UUID.test(id)) return notFound()
  try {
    const [coupon, takers] = await Promise.all([getCoupon(id), couponTakers(id)])
    return coupon ? NextResponse.json({ coupon, takers }) : notFound()
  } catch (e) {
    return failed('read', e)
  }
}

// PATCH { status } pauses it, lets it go on or ends it; else the fields to change (lib/platform-coupons/schema.ts).
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const me = await requireController(req, 'marketing:write')
  if (me instanceof NextResponse) return me
  const { id } = await params
  if (!UUID.test(id)) return notFound()
  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) return NextResponse.json({ error: 'Nothing to change' }, { status: 400 })
  const by = { userId: me.userId, email: me.email, request: req }
  try {
    if (!('status' in body)) return answer(await updateCoupon(id, body, by))
    const status = COUPON_STATUSES.find(s => s === body.status)
    if (!status || Object.keys(body).length > 1) return NextResponse.json({ error: 'Send a status on its own: active, paused or ended' }, { status: 400 })
    return answer(await setCouponStatus(id, status, by))
  } catch (e) {
    return failed('change', e)
  }
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const me = await requireController(req, 'marketing:write')
  if (me instanceof NextResponse) return me
  const { id } = await params
  if (!UUID.test(id)) return notFound()
  try {
    const r = await deleteCoupon(id, { userId: me.userId, email: me.email, request: req })
    return r.ok ? NextResponse.json({ ok: true }) : answer(r)
  } catch (e) {
    return failed('delete', e)
  }
}
