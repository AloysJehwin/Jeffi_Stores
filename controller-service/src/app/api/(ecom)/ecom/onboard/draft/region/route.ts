import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { OWNER_COOKIE, resolveOwnerSession } from '@/lib/auth/owner-session'
import { extractSessionSignals } from '@/lib/auth/session-signals-request'
import { visitorGeo } from '@controller/lib/marketing/ecom-traffic/geo'
import { intlSignupsEnabled } from '@controller/lib/region/intl-signups'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// What the wizard's country question starts from: the visitor's country (the edge's geo header, else the browser's
// zone and language it passes) and whether stores outside India get past the waitlist yet.
export async function GET(request: NextRequest) {
  const sid = (await cookies()).get(OWNER_COOKIE)?.value
  const owner = await resolveOwnerSession(sid, extractSessionSignals(request))
  if (!owner) return NextResponse.json({ error: await controllerApi('notSignedIn') }, { status: 401 })
  const q = request.nextUrl.searchParams
  const { country } = visitorGeo(request.headers, q.get('tz')?.slice(0, 64), q.get('lang')?.slice(0, 35))
  return NextResponse.json({ country, intlOpen: await intlSignupsEnabled() })
}
