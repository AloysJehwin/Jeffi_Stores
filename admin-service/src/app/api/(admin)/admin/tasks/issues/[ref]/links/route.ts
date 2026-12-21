import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { parseBody, taskError } from '@/lib/tasks/api'
import { addLink } from '@/lib/tasks/links'
import { LinkSchema } from '@/lib/tasks/schemas'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest, { params }: { params: Promise<{ ref: string }> }) {
  const admin = await requireAdminScope(request, 'tasks:write')
  if (admin instanceof NextResponse) return admin
  const body = await parseBody(request, LinkSchema)
  if (!body.ok) return body.res
  try {
    return NextResponse.json({ link: await addLink(admin.adminId, (await params).ref, body.data) }, { status: 201 })
  } catch (err) {
    return taskError(err, 'tasks link')
  }
}
