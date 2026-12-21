import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { parseBody, taskError } from '@/lib/tasks/api'
import { createProject, listProjects } from '@/lib/tasks/projects'
import { ProjectCreateSchema } from '@/lib/tasks/schemas'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'tasks:read')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json({ projects: await listProjects({ all: request.nextUrl.searchParams.get('all') === '1' }) })
  } catch (err) {
    return taskError(err, 'tasks projects')
  }
}

export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'tasks:write')
  if (admin instanceof NextResponse) return admin
  const body = await parseBody(request, ProjectCreateSchema)
  if (!body.ok) return body.res
  try {
    return NextResponse.json({ project: await createProject(admin.adminId, body.data) }, { status: 201 })
  } catch (err) {
    return taskError(err, 'tasks project create')
  }
}
