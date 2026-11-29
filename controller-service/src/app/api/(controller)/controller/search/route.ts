import type { NextRequest } from 'next/server'
import { controllerRoute } from '@controller/lib/team-access/http'
import { searchControllerRecords } from '@controller/lib/search/entities'

export const dynamic = 'force-dynamic'

// Top-bar search: records only, each type gated by the member's own read scope (pages and actions are indexed client-side).
export async function GET(req: NextRequest) {
  return controllerRoute(req, null, async s => ({ groups: await searchControllerRecords(req.nextUrl.searchParams.get('q') ?? '', s) }))
}
