import { NextRequest, NextResponse } from 'next/server'
import { studioOwner } from '@controller/lib/site-studio/http'
import { dropCoupon } from '@controller/lib/platform-coupons/claims'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The owner gives a coupon back while nothing of it is held or used. */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ claimId: string }> }) {
  const owner = await studioOwner(request)
  if (owner instanceof NextResponse) return owner
  const { claimId } = await params
  if (!UUID.test(claimId) || !(await dropCoupon(owner.id, claimId))) return NextResponse.json({ error: 'This coupon is in use.' }, { status: 409 })
  return NextResponse.json({ ok: true })
}
