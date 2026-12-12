import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminScope } from '@/lib/auth/jwt'
import { listMessages, postMessage, presignAttachments } from '@/lib/team-hub/messages'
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
  attachments: z.array(z.object({ url: z.string().max(2000), name: z.string().max(200), type: z.string().max(100), size: z.number().min(0) })).max(5).optional(),
})

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'team_hub:read')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  const sp = request.nextUrl.searchParams
  const q = Query.safeParse({ before: sp.get('before') ?? undefined, after: sp.get('after') ?? undefined, thread: sp.get('thread') ?? undefined, limit: sp.get('limit') ?? undefined })
  if (!q.success) return NextResponse.json({ error: 'Invalid query' }, { status: 400 })
  try {
    return NextResponse.json(await listMessages(admin.adminId, id, { before: q.data.before, after: q.data.after, threadRootId: q.data.thread, limit: q.data.limit }))
  } catch (err) {
    return teamError(err, 'team-hub messages')
  }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'team_hub:write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  const body = await parseBody(request, Post)
  if (!body.ok) return body.res
  try {
    const message = await postMessage(admin.adminId, id, body.data)
    return NextResponse.json({ message: (await presignAttachments([message]))[0] }, { status: 201 })
  } catch (err) {
    return teamError(err, 'team-hub messages')
  }
}
