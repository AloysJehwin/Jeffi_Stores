import { NextRequest, NextResponse } from 'next/server'
import { readJson, studioOwner } from '@controller/lib/site-studio/http'
import { couponOffer, ownerCoupons, takeCoupon } from '@controller/lib/platform-coupons/claims'
import { COUPON_COOKIE, linkCode } from '@controller/lib/platform-coupons/link'
import type { CouponSource } from '@controller/lib/platform-coupons/types'

export const dynamic = 'force-dynamic'

// The owner's coupons of the platform (lib/platform-coupons): what they took and one the portal may offer (GET), and
// taking a typed code (POST { code, from }). Works before there is a store. A refusal carries its reason; the words are
// the portal's (controller.ecom coupons.refused). A link's code is answered once: its cookie goes with either answer.

const SOURCES: readonly CouponSource[] = ['link', 'your_site', 'plan', 'billing', 'offer']

export async function GET(request: NextRequest) {
  const owner = await studioOwner(request)
  if (owner instanceof NextResponse) return owner
  const [coupons, offer] = await Promise.all([ownerCoupons(owner.id), couponOffer(owner.id)])
  return NextResponse.json({ coupons, offer: offer && { code: offer.code, benefits: offer.benefits, endsAt: offer.endsAt } })
}

export async function POST(request: NextRequest) {
  const owner = await studioOwner(request)
  if (owner instanceof NextResponse) return owner
  const body = await readJson(request)
  const code = typeof body?.code === 'string' ? body.code.slice(0, 64) : ''
  const from = SOURCES.find(s => s === body?.from) ?? 'billing'
  const r = await takeCoupon({ ownerId: owner.id, code, from })
  const res = r.ok
    ? NextResponse.json({ coupon: r.coupon })
    : NextResponse.json({ error: 'This coupon can’t be used.', reason: r.reason }, { status: r.reason === 'unknown' ? 404 : 409 })
  // Not a newer link's code, opened in another tab meanwhile.
  if (from === 'link' && linkCode(request.cookies.get(COUPON_COOKIE)?.value) === linkCode(code)) res.cookies.delete(COUPON_COOKIE)
  return res
}
