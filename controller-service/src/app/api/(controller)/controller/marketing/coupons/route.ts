import { NextRequest, NextResponse } from 'next/server'
import { requireController } from '@/lib/controller-auth/gate'
import { createCoupon, listCoupons } from '@controller/lib/platform-coupons/admin'

export const dynamic = 'force-dynamic'

// Marketing > Coupons: the coupons of the platform (lib/platform-coupons), which owners use in the portal.
// GET ?state=&search= → { coupons, totals }. POST a coupon as lib/platform-coupons/schema.ts takes it → { coupon }.
export async function GET(req: NextRequest) {
  const me = await requireController(req, 'marketing:read')
  if (me instanceof NextResponse) return me
  const q = req.nextUrl.searchParams
  try {
    return NextResponse.json(await listCoupons({ state: q.get('state') ?? '', search: q.get('search') ?? '' }))
  } catch (e) {
    console.error('[coupons] list failed:', e)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const me = await requireController(req, 'marketing:write')
  if (me instanceof NextResponse) return me
  const body = await req.json().catch(() => null)
  try {
    const r = await createCoupon(body, { userId: me.userId, email: me.email, request: req })
    if (r.ok) return NextResponse.json({ coupon: r.coupon }, { status: 201 })
    const { ok: _ok, status, ...why } = r
    return NextResponse.json(why, { status })
  } catch (e) {
    console.error('[coupons] create failed:', e)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
