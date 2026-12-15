import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireController } from '@/lib/controller-auth/gate'
import { disconnectEcomMetaAds, ecomMetaAdsStatus, listEcomAdAccounts, selectEcomAdAccount } from '@controller/lib/marketing/meta-ads/account'
import { clearEcomMetaReportCache } from '@controller/lib/marketing/meta-ads/report'
import { invalid } from '@controller/lib/marketing/meta-ads/api'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// Ecom's Meta Ads connection: status (with the reachable ad accounts while one is still to be picked), picking the
// account after Facebook sign-in, and disconnecting. Changes nothing in Meta.
export async function GET(request: NextRequest) {
  const me = await requireController(request, 'marketing:read')
  if (me instanceof NextResponse) return me
  const status = await ecomMetaAdsStatus()
  if (!status.needsAccount) return NextResponse.json(status)
  try {
    return NextResponse.json({ ...status, accounts: await listEcomAdAccounts() })
  } catch (e) {
    return NextResponse.json({ ...status, accounts: [], accountError: String((e as any)?.message ?? e).slice(0, 300) })
  }
}

const Body = z.object({ adAccountId: z.string().regex(/^(act_)?\d{1,30}$/) })

export async function POST(request: NextRequest) {
  const me = await requireController(request, 'marketing:write')
  if (me instanceof NextResponse) return me
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return invalid(parsed.error)
  try {
    await selectEcomAdAccount(parsed.data.adAccountId)
    clearEcomMetaReportCache()
    return NextResponse.json(await ecomMetaAdsStatus())
  } catch (e) {
    return NextResponse.json({ error: String((e as any)?.message ?? e).slice(0, 400) }, { status: 400 })
  }
}

export async function DELETE(request: NextRequest) {
  const me = await requireController(request, 'marketing:write')
  if (me instanceof NextResponse) return me
  await disconnectEcomMetaAds()
  clearEcomMetaReportCache()
  return NextResponse.json(await ecomMetaAdsStatus())
}
