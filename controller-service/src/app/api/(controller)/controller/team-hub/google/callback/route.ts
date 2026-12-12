import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireController } from '@/lib/controller-auth/gate'
import { returnToAdmin } from '@/lib/shared/oauth-state'
import { exchangeCode, verifyTeamState } from '@/lib/google/oauth'
import { saveGoogleAccount } from '@controller/lib/team-hub'
import { parseBody, teamError } from '@/lib/team-hub/api'
import { CONTROLLER_STATE_OWNER, controllerRedirectUri, controllerTeamHubUrl } from '@controller/lib/team-hub/google'

export const dynamic = 'force-dynamic'

// gate: signed state. Google returns cross-site without the controller cookie, so this step only checks the HMAC state
// and hands the one-time code to the member's own tab in the URL fragment; POST below finishes it under their session.
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const state = verifyTeamState(sp.get('state'), 'ctl_team_hub_google')
  const back = controllerTeamHubUrl('meetings')
  if (!state || state.tenantId !== CONTROLLER_STATE_OWNER) return returnToAdmin(`${back}#google_error=bad_state`)
  const denied = sp.get('error')
  if (denied) return returnToAdmin(`${back}#google_error=${encodeURIComponent(denied.slice(0, 60))}`)
  const code = sp.get('code')
  if (!code) return returnToAdmin(`${back}#google_error=missing_params`)
  return returnToAdmin(`${back}#google_code=${encodeURIComponent(code)}&google_state=${encodeURIComponent(sp.get('state')!)}`)
}

const Finish = z.object({ code: z.string().min(1).max(2000), state: z.string().min(1).max(4000) })

export async function POST(request: NextRequest) {
  const me = await requireController(request, 'collab:write')
  if (me instanceof NextResponse) return me
  const body = await parseBody(request, Finish)
  if (!body.ok) return body.res
  const state = verifyTeamState(body.data.state, 'ctl_team_hub_google')
  // Only the member who started the sign-in may finish it.
  if (!state || state.adminId !== me.userId || state.tenantId !== CONTROLLER_STATE_OWNER) {
    return NextResponse.json({ error: 'This Google sign-in has expired. Connect again.' }, { status: 400 })
  }
  try {
    const x = await exchangeCode(body.data.code, controllerRedirectUri())
    await saveGoogleAccount(me.userId, x)
    return NextResponse.json({ ok: true, email: x.email })
  } catch (err) {
    return teamError(err, 'team-hub google callback')
  }
}
