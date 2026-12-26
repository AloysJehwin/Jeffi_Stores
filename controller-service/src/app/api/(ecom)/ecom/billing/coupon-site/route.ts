import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { ownerApi } from '@controller/lib/ecom/owner-api'
import { siteCouponPicks, takeAddonCoupon } from '@controller/lib/billing/coupon-apply'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// A Showcase coupon placed on the site the owner picks (with one site it places itself): free months on a site not
// paid yet, its share back on one paid already. 409 when it can't go there.
const Schema = z.object({ claimId: z.string().min(1).max(64), index: z.number().int().min(0).max(20), siteId: z.string().uuid() })

export async function POST(request: NextRequest) {
  const ctx = await ownerApi(request)
  if (ctx instanceof NextResponse) return ctx
  const parsed = Schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: await controllerApi('unknownAction') }, { status: 400 })
  const { claimId, index, siteId } = parsed.data
  const pick = (await siteCouponPicks(ctx.tenant.id)).find(p => p.claimId === claimId && p.index === index)
  if (!pick || !pick.sites.some(s => s.id === siteId)) return NextResponse.json({ ok: false }, { status: 409 })
  const ok = await takeAddonCoupon(ctx.tenant.id, { kind: pick.kind, ref: siteId }, { claimId, index }).catch(e => {
    console.error('[billing:coupon-site]', e)
    return false
  })
  return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ ok: false }, { status: 409 })
}
