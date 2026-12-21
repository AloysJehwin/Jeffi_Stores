import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { parseBody, taskError } from '@/lib/tasks/api'
import { getProject, saveWorkflow } from '@/lib/tasks/projects'
import { WorkflowSchema } from '@/lib/tasks/schemas'

export const dynamic = 'force-dynamic'

/** The whole workflow in order; a removed status in use needs `moveTo[removedId]`. */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'tasks:write')
  if (admin instanceof NextResponse) return admin
  const body = await parseBody(request, WorkflowSchema)
  if (!body.ok) return body.res
  try {
    const project = await getProject((await params).id)
    return NextResponse.json({ project: await saveWorkflow(project.id, body.data) })
  } catch (err) {
    return taskError(err, 'tasks workflow')
  }
}
