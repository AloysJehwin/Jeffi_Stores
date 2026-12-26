import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { z } from 'zod'
import { OWNER_COOKIE, resolveOwnerSession } from '@/lib/auth/owner-session'
import { extractSessionSignals } from '@/lib/auth/session-signals-request'
import { getCatalog, planCompute } from '@controller/lib/compute/catalog'
import { ComputeSpecSchema } from '@controller/lib/compute/schema'
import { quoteForPlan } from '@controller/lib/compute/quote'
import { controllerApi } from '@/lib/i18n/api-text'
import { getOwnerTenants } from '@/lib/tenant-registry'
import { ADDON_IDS } from '@/lib/billing/addons'
import { runningPlanCoupon, signupCoupon, type QuoteCoupon } from '@controller/lib/billing/coupon-preview'

export const dynamic = 'force-dynamic'

const Body = z.object({
  planSlug: z.string().max(40),
  spec: ComputeSpecSchema,
  // The owner's coupons on this price: the sign-up wizard's first payment, or (tenantId) a running store's plan change.
  coupon: z.object({ interval: z.enum(['monthly', 'yearly']), addons: z.array(z.enum(ADDON_IDS)).max(ADDON_IDS.length).optional(), tenantId: z.string().uuid().optional() }).optional(),
})

/** The server's price for a compute choice on a plan, whether it is allowed and fits, and whether there is capacity; with `coupon`, what the owner's coupons do to it. */
export async function POST(request: NextRequest) {
  const owner = await resolveOwnerSession((await cookies()).get(OWNER_COOKIE)?.value, extractSessionSignals(request))
  if (!owner) return NextResponse.json({ error: await controllerApi('notSignedIn') }, { status: 401 })
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 })
  const plan = await planCompute(parsed.data.planSlug)
  if (!plan) return NextResponse.json({ error: await controllerApi('unknownPlan') }, { status: 400 })
  const quote = await quoteForPlan(parsed.data.spec, plan, await getCatalog())
  const c = parsed.data.coupon
  if (!c) return NextResponse.json(quote)
  let coupon: QuoteCoupon | null = null
  const monthlyPaise = quote.total ? Math.round(quote.total.total * 100) : 0
  if (monthlyPaise > 0) {
    const o = { planSlug: parsed.data.planSlug, interval: c.interval }
    if (c.tenantId) {
      const owns = (await getOwnerTenants(owner.id)).some(t => t.id === c.tenantId)
      if (!owns) return NextResponse.json({ error: await controllerApi('storeNotFound') }, { status: 404 })
      coupon = await runningPlanCoupon(c.tenantId, { ...o, monthlyPaise }).catch(() => null)
    } else coupon = await signupCoupon({ ...o, ownerId: owner.id, planPaise: monthlyPaise, addons: [...new Set(c.addons ?? [])] }).catch(() => null)
  }
  return NextResponse.json({ ...quote, coupon })
}
