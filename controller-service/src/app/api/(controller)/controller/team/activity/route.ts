import type { NextRequest } from 'next/server'
import { TeamError } from '@controller/lib/team-access/errors'
import { controllerRoute } from '@controller/lib/team-access/http'
import { listActivity, readCursors, decodeCursor } from '@controller/lib/team-access/activity/store'
import { ACTIVITY_VIEWS, type ActivityView } from '@controller/lib/team-access/activity/types'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function date(v: string | null, name: string): string | undefined {
  if (!v) return undefined
  const t = Date.parse(v)
  if (Number.isNaN(t)) throw new TeamError(400, `${name} is not a valid date.`)
  return new Date(t).toISOString()
}

// The cached activity of team members in GitHub, Azure and AWS and their dev credential use, newest first, plus how
// fresh each provider source is.
export async function GET(req: NextRequest) {
  return controllerRoute(req, 'team:read', async () => {
    const q = req.nextUrl.searchParams
    const system = q.get('system') || undefined
    if (system && !(ACTIVITY_VIEWS as string[]).includes(system)) throw new TeamError(400, 'Unknown system.')
    const userId = q.get('userId') || undefined
    if (userId && !UUID.test(userId)) throw new TeamError(400, 'userId is not valid.')
    const cursor = q.get('cursor') || undefined
    if (cursor) decodeCursor(cursor)
    const limit = q.get('limit')
    if (limit && !/^\d+$/.test(limit)) throw new TeamError(400, 'limit must be a number.')
    const { events, nextCursor } = await listActivity({ system: system as ActivityView | undefined, userId, from: date(q.get('from'), 'from'), to: date(q.get('to'), 'to'), cursor, limit: limit ? Number(limit) : undefined })
    return { events, nextCursor, sources: await readCursors() }
  })
}
