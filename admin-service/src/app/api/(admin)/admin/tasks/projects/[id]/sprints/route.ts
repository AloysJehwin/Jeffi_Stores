import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { parseBody, taskError } from '@/lib/tasks/api'
import { SprintCreateSchema } from '@/lib/tasks/schemas'
import { createSprint, listSprints } from '@/lib/tasks/sprints'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

/** Active, then planned, then closed (newest first). */
export async function GET(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'tasks:read')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json({ sprints: await listSprints((await params).id) })
  } catch (err) {
    return taskError(err, 'tasks sprints')
  }
}

export async function POST(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'tasks:write')
  if (admin instanceof NextResponse) return admin
  const body = await parseBody(request, SprintCreateSchema)
  if (!body.ok) return body.res
  try {
    return NextResponse.json({ sprint: await createSprint(admin.adminId, (await params).id, body.data) }, { status: 201 })
  } catch (err) {
    return taskError(err, 'tasks sprint create')
  }
}
