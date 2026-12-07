import { NextResponse } from 'next/server'
import { shopperPolicies } from '@/lib/i18n/content/site-content'

export const dynamic = 'force-dynamic'

// The /legal index as JSON for the mobile app (the web page renders the same module server-side), in the request's
// language (?locale= for the app). Private: the answer depends on the language headers and cookie.
export async function GET(request: Request) {
  const policies = await shopperPolicies(new URL(request.url).searchParams.get('locale'))
  return NextResponse.json(
    {
      policies: policies
        .filter(p => !p.unlisted)
        .map(({ slug, title, description, lastUpdated }) => ({ slug, title, description, lastUpdated })),
    },
    { headers: { 'Cache-Control': 'private, max-age=3600', Vary: 'Accept-Language, Cookie' } }
  )
}
