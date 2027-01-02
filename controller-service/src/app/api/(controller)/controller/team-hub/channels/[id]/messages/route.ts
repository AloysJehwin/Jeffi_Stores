import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireController } from '@/lib/controller-auth/gate'
import { clearChannel, listMessages, postMessage } from '@controller/lib/team-hub'
import { parseBody, teamError } from '@/lib/team-hub/api'

export const dynamic = 'force-dynamic'

const uuid = z.string().uuid()
const Query = z.object({
  before: uuid.optional(),
  after: uuid.optional(),
  thread: uuid.optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
})
const Post = z.object({
  body: z.string().max(4000).default(''),
  threadRootId: uuid.nullish(),
  attachments: z.array(z.object({ key: z.string().max(300), name: z.string().max(200), duration: z.number().min(0).nullish(), width: z.number().min(0).nullish(), height: z.number().min(0).nullish(), voice: z.boolean().optional() })).max(10).optional(),
})

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const me = await requireController(request, 'collab:read')
  if (me instanceof NextResponse) return me
  const { id } = await params
  const sp = request.nextUrl.searchParams
  const q = Query.safeParse({ before: sp.get('before') ?? undefined, after: sp.get('after') ?? undefined, thread: sp.get('thread') ?? undefined, limit: sp.get('limit') ?? undefined })
  if (!q.success) return NextResponse.json({ error: 'Invalid query' }, { status: 400 })
  try {
    return NextResponse.json(await listMessages(me.userId, id, { before: q.data.before, after: q.data.after, threadRootId: q.data.thread, limit: q.data.limit }))
  } catch (err) {
    return teamError(err, 'team-hub messages')
  }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const me = await requireController(request, 'collab:write')
  if (me instanceof NextResponse) return me
  const { id } = await params
  const body = await parseBody(request, Post)
  if (!body.ok) return body.res
  try {
    return NextResponse.json({ message: await postMessage(me.userId, id, body.data) }, { status: 201 })
  } catch (err) {
    return teamError(err, 'team-hub messages')
  }
}

const Clear = z.object({ what: z.enum(['mine', 'all']) })

/** Deletes the chat's content; the chat and its members stay. */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const me = await requireController(request, 'collab:write')
  if (me instanceof NextResponse) return me
  const { id } = await params
  const body = await parseBody(request, Clear)
  if (!body.ok) return body.res
  try {
    await clearChannel(me.userId, id, body.data.what, me.role === 'administrator')
    return NextResponse.json({ ok: true })
  } catch (err) {
    return teamError(err, 'team-hub messages')
  }
}
