import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireController } from '@/lib/controller-auth/gate'
import { listChannels, updateGroup } from '@controller/lib/team-hub'
import { parseBody, teamError } from '@/lib/team-hub/api'

export const dynamic = 'force-dynamic'

const Patch = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  topic: z.string().max(500).nullable().optional(),
  archived: z.boolean().optional(),
  muted: z.boolean().optional(),
})

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const me = await requireController(request, 'collab:read')
  if (me instanceof NextResponse) return me
  const { id } = await params
  try {
    const channel = (await listChannels(me.userId)).find(c => c.id === id)
    return channel ? NextResponse.json({ channel }) : NextResponse.json({ error: 'Channel not found' }, { status: 404 })
  } catch (err) {
    return teamError(err, 'team-hub channel')
  }
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const me = await requireController(request, 'collab:write')
  if (me instanceof NextResponse) return me
  const { id } = await params
  const body = await parseBody(request, Patch)
  if (!body.ok) return body.res
  try {
    await updateGroup(id, me.userId, body.data)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return teamError(err, 'team-hub channel')
  }
}
