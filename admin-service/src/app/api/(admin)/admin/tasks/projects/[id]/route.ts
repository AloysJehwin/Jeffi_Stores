import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { parseBody, taskError } from '@/lib/tasks/api'
import { getProject, updateProject } from '@/lib/tasks/projects'
import { ProjectPatchSchema } from '@/lib/tasks/schemas'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

/** By id or key. */
export async function GET(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'tasks:read')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json({ project: await getProject((await params).id) })
  } catch (err) {
    return taskError(err, 'tasks project')
  }
}

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'tasks:write')
  if (admin instanceof NextResponse) return admin
  const body = await parseBody(request, ProjectPatchSchema)
  if (!body.ok) return body.res
  try {
    const project = await getProject((await params).id)
    return NextResponse.json({ project: await updateProject(project.id, body.data) })
  } catch (err) {
    return taskError(err, 'tasks project update')
  }
}
