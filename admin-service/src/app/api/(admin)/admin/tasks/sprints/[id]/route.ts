import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { idOf, parseBody, taskError } from '@/lib/tasks/api'
import { SprintPatchSchema } from '@/lib/tasks/schemas'
import { deleteSprint, updateSprint } from '@/lib/tasks/sprints'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'tasks:write')
  if (admin instanceof NextResponse) return admin
  const body = await parseBody(request, SprintPatchSchema)
  if (!body.ok) return body.res
  try {
    return NextResponse.json({ sprint: await updateSprint(idOf((await params).id, 'sprintNotFound'), body.data) })
  } catch (err) {
    return taskError(err, 'tasks sprint update')
  }
}

/** Planned or active only; its issues go back to the backlog. */
export async function DELETE(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'tasks:write')
  if (admin instanceof NextResponse) return admin
  try {
    await deleteSprint(idOf((await params).id, 'sprintNotFound'))
    return NextResponse.json({ ok: true })
  } catch (err) {
    return taskError(err, 'tasks sprint delete')
  }
}
