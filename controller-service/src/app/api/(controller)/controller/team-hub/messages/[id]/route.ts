import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireController } from '@/lib/controller-auth/gate'
import { deleteMessage, editMessage } from '@controller/lib/team-hub'
import { parseBody, teamError } from '@/lib/team-hub/api'

export const dynamic = 'force-dynamic'

const Edit = z.object({ body: z.string().trim().min(1).max(4000) })

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const me = await requireController(request, 'collab:write')
  if (me instanceof NextResponse) return me
  const { id } = await params
  const body = await parseBody(request, Edit)
  if (!body.ok) return body.res
  try {
    return NextResponse.json({ message: await editMessage(me.userId, id, body.data.body) })
  } catch (err) {
    return teamError(err, 'team-hub message')
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const me = await requireController(request, 'collab:write')
  if (me instanceof NextResponse) return me
  const { id } = await params
  try {
    await deleteMessage(me.userId, id, me.role === 'administrator')
    return NextResponse.json({ ok: true })
  } catch (err) {
    return teamError(err, 'team-hub message')
  }
}
