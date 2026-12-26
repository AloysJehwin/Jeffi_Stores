import { NextRequest, NextResponse } from 'next/server'
import { readJson, studioOwner } from '@controller/lib/site-studio/http'
import { couponOffer, ownerCoupons, takeCoupon } from '@controller/lib/platform-coupons/claims'
import { COUPON_COOKIE, linkCode } from '@controller/lib/platform-coupons/link'
import type { CouponSource } from '@controller/lib/platform-coupons/types'
import { applyOwnerCoupons } from '@controller/lib/billing/coupon-apply'

export const dynamic = 'force-dynamic'

// The owner's coupons of the platform (lib/platform-coupons): what they took and one the portal may offer (GET), and
// taking a typed code (POST { code, from }). Works before there is a store. A refusal carries its reason; the words are
// the portal's (controller.ecom coupons.refused). A taken coupon goes onto the bill at once (lib/billing/coupon-apply.ts).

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
  const res = await answer(owner, code, from)
  // A link's code is answered once, either way. Not a newer link's, opened in another tab meanwhile.
  if (from === 'link' && linkCode(request.cookies.get(COUPON_COOKIE)?.value) === linkCode(code)) res.cookies.delete(COUPON_COOKIE)
  return res
}

async function answer(owner: { id: string }, code: string, from: CouponSource): Promise<NextResponse> {
  const r = await takeCoupon({ ownerId: owner.id, code, from })
  if (r.ok) {
    if (!(await applyOwnerCoupons(owner.id).catch(e => (console.error('[coupons] not applied on take:', e?.message || e), 0)))) return NextResponse.json({ coupon: r.coupon })
    return NextResponse.json({ coupon: (await ownerCoupons(owner.id)).find(c => c.claimId === r.coupon.claimId) ?? r.coupon })
  }
  return NextResponse.json({ error: 'This coupon can’t be used.', reason: r.reason }, { status: r.reason === 'unknown' ? 404 : 409 })
}
