import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { idOf, parseBody, taskError } from '@/lib/tasks/api'
import { deleteComponent, updateComponent } from '@/lib/tasks/projects'
import { ComponentPatchSchema } from '@/lib/tasks/schemas'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'tasks:write')
  if (admin instanceof NextResponse) return admin
  const body = await parseBody(request, ComponentPatchSchema)
  if (!body.ok) return body.res
  try {
    return NextResponse.json({ component: await updateComponent(idOf((await params).id, 'componentNotFound'), body.data) })
  } catch (err) {
    return taskError(err, 'tasks component update')
  }
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'tasks:write')
  if (admin instanceof NextResponse) return admin
  try {
    await deleteComponent(idOf((await params).id, 'componentNotFound'))
    return NextResponse.json({ ok: true })
  } catch (err) {
    return taskError(err, 'tasks component delete')
  }
}
