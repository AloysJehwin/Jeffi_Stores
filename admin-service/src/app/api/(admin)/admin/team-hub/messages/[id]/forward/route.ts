import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminScope } from '@/lib/auth/jwt'
import { forwardMessage } from '@/lib/team-hub/forward'
import { parseBody, teamError } from '@/lib/team-hub/api'

export const dynamic = 'force-dynamic'

const uuid = z.string().uuid()
const Body = z.object({ channelIds: z.array(uuid).max(10).optional(), adminIds: z.array(uuid).max(10).optional(), note: z.string().max(1000).optional() })

// Copies a message (attachments and records included) to up to 10 channels or DMs.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'team_hub:write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  const body = await parseBody(request, Body)
  if (!body.ok) return body.res
  try {
    return NextResponse.json({ channelIds: await forwardMessage(admin.adminId, id, body.data) }, { status: 201 })
  } catch (err) {
    return teamError(err, 'team-hub forward')
  }
}
