import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminScope } from '@/lib/auth/jwt'
import { searchMessages } from '@/lib/team-hub/search'
import { teamError } from '@/lib/team-hub/api'

export const dynamic = 'force-dynamic'

const Query = z.object({ q: z.string().trim().min(2).max(100), channel: z.string().uuid().optional(), type: z.enum(['messages', 'files']).default('messages') })

// Searches message text or file names across the channels this member belongs to.
export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'team_hub:read')
  if (admin instanceof NextResponse) return admin
  const sp = request.nextUrl.searchParams
  const q = Query.safeParse({ q: sp.get('q') ?? '', channel: sp.get('channel') ?? undefined, type: sp.get('type') ?? undefined })
  if (!q.success) return NextResponse.json({ error: 'Type at least 2 characters' }, { status: 400 })
  try {
    return NextResponse.json({ results: await searchMessages(admin.adminId, { q: q.data.q, channelId: q.data.channel, type: q.data.type }) })
  } catch (err) {
    return teamError(err, 'team-hub search')
  }
}
