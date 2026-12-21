import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { taskError } from '@/lib/tasks/api'
import { getBacklog } from '@/lib/tasks/backlog'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'tasks:read')
  if (admin instanceof NextResponse) return admin
  const sp = request.nextUrl.searchParams
  try {
    return NextResponse.json(await getBacklog({ project: sp.get('project')?.slice(0, 64) ?? null, q: sp.get('q')?.slice(0, 100) ?? null }))
  } catch (err) {
    return taskError(err, 'tasks backlog')
  }
}
