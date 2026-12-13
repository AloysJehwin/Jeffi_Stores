import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { adminReturnBase } from '@/lib/integrations/oauth'
import { credentialOwnerId } from '@/lib/integrations/owner'
import { authorizeUrl, googleConfigured, signTeamState, teamRedirectUri } from '@/lib/google/oauth'
import { teamError } from '@/lib/team-hub/api'

export const dynamic = 'force-dynamic'

// Starts the member's own Google sign-in. A GET that sends them to Google, so it takes the write scope.
export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'team_hub:write')
  if (admin instanceof NextResponse) return admin
  if (!googleConfigured()) return NextResponse.json({ error: 'Google sign-in is not configured for this platform' }, { status: 503 })
  try {
    const state = signTeamState(admin.adminId, await credentialOwnerId(), await adminReturnBase(request))
    return NextResponse.redirect(authorizeUrl({ redirectUri: teamRedirectUri(), state }))
  } catch (err) {
    return teamError(err, 'team-hub google connect')
  }
}
