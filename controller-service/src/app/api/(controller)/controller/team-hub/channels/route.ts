import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireController } from '@/lib/controller-auth/gate'
import { createGroup, listChannels, openDm } from '@controller/lib/team-hub'
import { parseBody, teamError } from '@/lib/team-hub/api'

export const dynamic = 'force-dynamic'

const uuid = z.string().uuid()
const Create = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('dm'), memberId: uuid }),
  z.object({ kind: z.literal('group'), name: z.string().trim().min(1).max(120), topic: z.string().max(500).nullish(), memberIds: z.array(uuid).max(200).default([]) }),
])

export async function GET(request: NextRequest) {
  const me = await requireController(request, 'collab:read')
  if (me instanceof NextResponse) return me
  try {
    return NextResponse.json({ channels: await listChannels(me.userId) })
  } catch (err) {
    return teamError(err, 'team-hub channels')
  }
}

export async function POST(request: NextRequest) {
  const me = await requireController(request, 'collab:write')
  if (me instanceof NextResponse) return me
  const body = await parseBody(request, Create)
  if (!body.ok) return body.res
  try {
    if (body.data.kind === 'dm') return NextResponse.json(await openDm(me.userId, body.data.memberId))
    const { name, topic, memberIds } = body.data
    return NextResponse.json({ channelId: await createGroup(me.userId, { name, topic, memberIds }) }, { status: 201 })
  } catch (err) {
    return teamError(err, 'team-hub channels')
  }
}
