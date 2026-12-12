import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminScope } from '@/lib/auth/jwt'
import { createGroup, listChannels, openDm } from '@/lib/team-hub/channels'
import { parseBody, teamError } from '@/lib/team-hub/api'

export const dynamic = 'force-dynamic'

const uuid = z.string().uuid()
const Create = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('dm'), memberId: uuid }),
  z.object({ kind: z.literal('group'), name: z.string().trim().min(1).max(120), topic: z.string().max(500).nullish(), memberIds: z.array(uuid).max(200).default([]) }),
])

export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'team_hub:read')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json({ channels: await listChannels(admin.adminId) })
  } catch (err) {
    return teamError(err, 'team-hub channels')
  }
}

export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'team_hub:write')
  if (admin instanceof NextResponse) return admin
  const body = await parseBody(request, Create)
  if (!body.ok) return body.res
  try {
    if (body.data.kind === 'dm') return NextResponse.json(await openDm(admin.adminId, body.data.memberId))
    const { name, topic, memberIds } = body.data
    return NextResponse.json({ channelId: await createGroup(admin.adminId, { name, topic, memberIds }) }, { status: 201 })
  } catch (err) {
    return teamError(err, 'team-hub channels')
  }
}
