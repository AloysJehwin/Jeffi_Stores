import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireController } from '@/lib/controller-auth/gate'
import { returnToAdmin } from '@/lib/shared/oauth-state'
import { ecomAdsPageUrl, finishEcomAdsOAuth, verifyEcomAdsState } from '@controller/lib/marketing/google-ads/account'
import { ecomAdsError, invalid } from '@controller/lib/marketing/google-ads/api'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// gate: signed state. Google returns cross-site without the controller cookie, so this step only checks the HMAC state
// and hands the one-time code to the member's own tab in the URL fragment; POST below finishes it under their session.
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const back = ecomAdsPageUrl()
  if (!verifyEcomAdsState(sp.get('state'))) return returnToAdmin(`${back}#ads_error=bad_state`)
  const denied = sp.get('error')
  if (denied) return returnToAdmin(`${back}#ads_error=${encodeURIComponent(denied.slice(0, 60))}`)
  const code = sp.get('code')
  if (!code) return returnToAdmin(`${back}#ads_error=missing_params`)
  return returnToAdmin(`${back}#ads_code=${encodeURIComponent(code)}&ads_state=${encodeURIComponent(sp.get('state')!)}`)
}

const Finish = z.object({ code: z.string().min(1).max(2000), state: z.string().min(1).max(4000) })

export async function POST(request: NextRequest) {
  const me = await requireController(request, 'marketing:write')
  if (me instanceof NextResponse) return me
  const parsed = Finish.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return invalid(parsed.error)
  // Only the member who started the sign-in may finish it.
  if (!verifyEcomAdsState(parsed.data.state, me.userId)) {
    return NextResponse.json({ error: 'This Google sign-in has expired. Connect again.' }, { status: 400 })
  }
  try {
    const r = await finishEcomAdsOAuth(parsed.data.code)
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.error === 'not_configured' ? 503 : 400 })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return ecomAdsError(e)
  }
}
