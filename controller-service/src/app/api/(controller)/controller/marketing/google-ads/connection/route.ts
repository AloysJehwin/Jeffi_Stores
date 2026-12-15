import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireController } from '@/lib/controller-auth/gate'
import { deleteEcomAdsConfig, ecomAdsStatus, linkEcomUnderManager, selectEcomAccount } from '@controller/lib/marketing/google-ads/account'
import { clearEcomReportCache } from '@controller/lib/marketing/google-ads/report'
import { ecomAdsError, invalid } from '@controller/lib/marketing/google-ads/api'
import { GoogleAdsApiError, GoogleAdsNotConfiguredError } from '@/lib/google-ads/client'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// Ecom's Google Ads connection: status, picking the account after Google sign-in, using the platform manager account
// for an account already linked under it, and disconnecting. Changes nothing in Google Ads.
export async function GET(request: NextRequest) {
  const me = await requireController(request, 'marketing:read')
  if (me instanceof NextResponse) return me
  return NextResponse.json(await ecomAdsStatus())
}

const Body = z.discriminatedUnion('method', [
  z.object({ method: z.literal('select'), customerId: z.string().trim().min(10).max(14), loginCustomerId: z.string().trim().max(14).nullable().optional() }),
  z.object({ method: z.literal('manager'), customerId: z.string().trim().min(10).max(14) }),
])

export async function POST(request: NextRequest) {
  const me = await requireController(request, 'marketing:write')
  if (me instanceof NextResponse) return me
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return invalid(parsed.error)
  try {
    const b = parsed.data
    if (b.method === 'select') await selectEcomAccount(b.customerId, b.loginCustomerId)
    else await linkEcomUnderManager(b.customerId)
    clearEcomReportCache()
    return NextResponse.json(await ecomAdsStatus())
  } catch (e) {
    if (e instanceof GoogleAdsApiError || e instanceof GoogleAdsNotConfiguredError) return ecomAdsError(e)
    return NextResponse.json({ error: String((e as any)?.message ?? e).slice(0, 400) }, { status: 400 })
  }
}

export async function DELETE(request: NextRequest) {
  const me = await requireController(request, 'marketing:write')
  if (me instanceof NextResponse) return me
  await deleteEcomAdsConfig()
  clearEcomReportCache()
  return NextResponse.json(await ecomAdsStatus())
}
