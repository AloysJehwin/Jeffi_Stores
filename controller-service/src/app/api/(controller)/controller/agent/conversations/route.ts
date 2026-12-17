import type { NextRequest } from 'next/server'
import { controllerRoute } from '@controller/lib/team-access/http'
import { listConversations } from '@controller/lib/controller-agent/conversations'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  return controllerRoute(req, 'overview:read', async s => {
    const limit = Math.min(parseInt(req.nextUrl.searchParams.get('limit') || '30', 10) || 30, 100)
    const rows = await listConversations(s.userId, limit)
    // `preview` kept for the same client as the store admin's.
    return { items: rows.map(r => ({ ...r, preview: r.title })) }
  })
}
