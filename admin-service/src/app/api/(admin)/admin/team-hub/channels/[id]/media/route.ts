import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminScope } from '@/lib/auth/jwt'
import { channelMedia } from '@/lib/team-hub/media'
import { teamError } from '@/lib/team-hub/api'

export const dynamic = 'force-dynamic'

const Query = z.object({ type: z.enum(['media', 'files', 'records']).default('media') })

// The channel's shared photos and videos, files and voice notes, or records (newest 100).
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'team_hub:read')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  const q = Query.safeParse({ type: request.nextUrl.searchParams.get('type') ?? undefined })
  if (!q.success) return NextResponse.json({ error: 'Invalid query' }, { status: 400 })
  try {
    return NextResponse.json(await channelMedia(admin.adminId, id, q.data.type))
  } catch (err) {
    return teamError(err, 'team-hub media')
  }
}
