import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { idOf, parseBody, taskError } from '@/lib/tasks/api'
import { SprintStartSchema } from '@/lib/tasks/schemas'
import { startSprint } from '@/lib/tasks/sprints'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'tasks:write')
  if (admin instanceof NextResponse) return admin
  const body = await parseBody(request, SprintStartSchema)
  if (!body.ok) return body.res
  try {
    return NextResponse.json({ sprint: await startSprint(idOf((await params).id, 'sprintNotFound'), body.data) })
  } catch (err) {
    return taskError(err, 'tasks sprint start')
  }
}
