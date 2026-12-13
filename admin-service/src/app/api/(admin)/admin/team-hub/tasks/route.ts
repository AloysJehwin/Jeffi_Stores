import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminScope } from '@/lib/auth/jwt'
import { createTask, listTasks } from '@/lib/team-hub/tasks'
import { RECORD_KINDS } from '@/lib/team-hub/records'
import { parseBody, teamError } from '@/lib/team-hub/api'

export const dynamic = 'force-dynamic'

const uuid = z.string().uuid()
const Query = z.object({ channel: uuid.optional(), mine: z.boolean(), status: z.enum(['open', 'done', 'all']).default('open') })
const Post = z.object({
  channelId: uuid,
  messageId: uuid.optional(),
  title: z.string().trim().min(1).max(200),
  notes: z.string().max(2000).optional(),
  assigneeId: uuid,
  dueAt: z.string().datetime({ offset: true }).optional(),
  record: z.object({ kind: z.enum(RECORD_KINDS), id: uuid }).optional(),
})

export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'team_hub:read')
  if (admin instanceof NextResponse) return admin
  const sp = request.nextUrl.searchParams
  const q = Query.safeParse({ channel: sp.get('channel') ?? undefined, mine: sp.get('mine') === '1', status: sp.get('status') ?? undefined })
  if (!q.success) return NextResponse.json({ error: 'Invalid query' }, { status: 400 })
  try {
    return NextResponse.json({ tasks: await listTasks(admin.adminId, { channelId: q.data.channel, mine: q.data.mine, status: q.data.status }) })
  } catch (err) {
    return teamError(err, 'team-hub tasks')
  }
}

// Hands a task to a channel member; they are notified.
export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'team_hub:write')
  if (admin instanceof NextResponse) return admin
  const body = await parseBody(request, Post)
  if (!body.ok) return body.res
  try {
    return NextResponse.json({ task: await createTask(admin.adminId, { ...body.data, viewer: { id: admin.adminId, role: admin.role, scopes: admin.scopes } }) }, { status: 201 })
  } catch (err) {
    return teamError(err, 'team-hub tasks')
  }
}
