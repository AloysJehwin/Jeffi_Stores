import { NextRequest, NextResponse } from 'next/server'
import { requireController } from '@/lib/controller-auth/gate'
import { authorizeUrl, googleConfigured, signTeamState } from '@/lib/google/oauth'
import { teamError } from '@/lib/team-hub/api'
import { CONTROLLER_STATE_OWNER, controllerRedirectUri } from '@controller/lib/team-hub/google'

export const dynamic = 'force-dynamic'

// Starts the member's own Google sign-in. A GET that sends them to Google, so it takes the write scope.
export async function GET(request: NextRequest) {
  const me = await requireController(request, 'collab:write')
  if (me instanceof NextResponse) return me
  if (!googleConfigured()) return NextResponse.json({ error: 'Google sign-in is not configured for this platform' }, { status: 503 })
  try {
    const state = signTeamState(me.userId, CONTROLLER_STATE_OWNER, undefined, 'ctl_team_hub_google')
    return NextResponse.redirect(authorizeUrl({ redirectUri: controllerRedirectUri(), state, loginHint: me.email }))
  } catch (err) {
    return teamError(err, 'team-hub google connect')
  }
}
