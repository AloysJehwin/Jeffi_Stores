import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { idOf, parseBody, taskError } from '@/lib/tasks/api'
import { SprintCompleteSchema } from '@/lib/tasks/schemas'
import { completeSprint } from '@/lib/tasks/sprints'

export const dynamic = 'force-dynamic'

/** Unfinished issues move to `moveTo`: 'backlog', a planned sprint's id, or 'new' (a sprint named after this one). */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'tasks:write')
  if (admin instanceof NextResponse) return admin
  const body = await parseBody(request, SprintCompleteSchema)
  if (!body.ok) return body.res
  try {
    return NextResponse.json(await completeSprint(admin.adminId, idOf((await params).id, 'sprintNotFound'), body.data.moveTo))
  } catch (err) {
    return taskError(err, 'tasks sprint complete')
  }
}
