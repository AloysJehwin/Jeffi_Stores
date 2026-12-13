import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminScope } from '@/lib/auth/jwt'
import { returnToAdmin } from '@/lib/shared/oauth-state'
import { tenantAdminBase } from '@/lib/integrations/oauth'
import { credentialOwnerId } from '@/lib/integrations/owner'
import { exchangeCode, teamRedirectUri, verifyTeamState } from '@/lib/google/oauth'
import { saveGoogleAccount } from '@/lib/team-hub/google-account'
import { parseBody, teamError } from '@/lib/team-hub/api'

export const dynamic = 'force-dynamic'

// gate: signed state. Google returns cross-site without the admin cookie, so this step only checks the HMAC state and
// hands the one-time code to the member's own tab in the URL fragment; POST below finishes it under their session.
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const state = verifyTeamState(sp.get('state'))
  const back = `${await tenantAdminBase(state)}/team-hub?tab=meetings`
  if (!state) return returnToAdmin(`${back}#google_error=bad_state`)
  const denied = sp.get('error')
  if (denied) return returnToAdmin(`${back}#google_error=${encodeURIComponent(denied.slice(0, 60))}`)
  const code = sp.get('code')
  if (!code) return returnToAdmin(`${back}#google_error=missing_params`)
  return returnToAdmin(`${back}#google_code=${encodeURIComponent(code)}&google_state=${encodeURIComponent(sp.get('state')!)}`)
}

const Finish = z.object({ code: z.string().min(1).max(2000), state: z.string().min(1).max(4000) })

export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'team_hub:write')
  if (admin instanceof NextResponse) return admin
  const body = await parseBody(request, Finish)
  if (!body.ok) return body.res
  const state = verifyTeamState(body.data.state)
  // Only the member who started the sign-in, in the store it started in, may finish it.
  if (!state || state.adminId !== admin.adminId || state.tenantId !== (await credentialOwnerId())) {
    return NextResponse.json({ error: 'This Google sign-in has expired. Connect again.' }, { status: 400 })
  }
  try {
    const x = await exchangeCode(body.data.code, teamRedirectUri())
    await saveGoogleAccount(admin.adminId, x)
    return NextResponse.json({ ok: true, email: x.email })
  } catch (err) {
    return teamError(err, 'team-hub google callback')
  }
}
