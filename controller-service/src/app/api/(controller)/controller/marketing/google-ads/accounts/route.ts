import { NextRequest, NextResponse } from 'next/server'
import { requireController } from '@/lib/controller-auth/gate'
import { listEcomAccounts } from '@controller/lib/marketing/google-ads/account'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// The accounts the Google sign-in can reach, to pick ecom's from (manager accounts expand to their clients).
export async function GET(request: NextRequest) {
  const me = await requireController(request, 'marketing:write')
  if (me instanceof NextResponse) return me
  try {
    return NextResponse.json(await listEcomAccounts())
  } catch (e) {
    return NextResponse.json({ error: String((e as any)?.message || 'Could not list Google Ads accounts').slice(0, 300) }, { status: 502 })
  }
}
