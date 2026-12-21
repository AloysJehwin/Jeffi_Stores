import { NextResponse, type NextRequest } from 'next/server'
import { controllerRoute } from '@controller/lib/team-access/http'
import { controllerComponentEntries } from '@controller/lib/search/components'

export const dynamic = 'force-dynamic'

// The component level of the top-bar search (sections and fields with their #c= links), for the pages and tabs this
// member can open. The client adds ?l=<locale>, so a language change is not served from the cache.
export async function GET(req: NextRequest) {
  return controllerRoute(req, null, async s =>
    NextResponse.json({ entries: await controllerComponentEntries(s) }, { headers: { 'Cache-Control': 'private, max-age=300' } })
  )
}
