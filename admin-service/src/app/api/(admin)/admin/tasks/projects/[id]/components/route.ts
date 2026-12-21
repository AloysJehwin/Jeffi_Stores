import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { parseBody, taskError } from '@/lib/tasks/api'
import { createComponent } from '@/lib/tasks/projects'
import { ComponentCreateSchema } from '@/lib/tasks/schemas'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'tasks:write')
  if (admin instanceof NextResponse) return admin
  const body = await parseBody(request, ComponentCreateSchema)
  if (!body.ok) return body.res
  try {
    return NextResponse.json({ component: await createComponent((await params).id, body.data) }, { status: 201 })
  } catch (err) {
    return taskError(err, 'tasks component create')
  }
}
