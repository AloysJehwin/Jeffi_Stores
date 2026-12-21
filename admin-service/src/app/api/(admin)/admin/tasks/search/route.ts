import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { taskError } from '@/lib/tasks/api'
import { searchIssues } from '@/lib/tasks/lookup'

export const dynamic = 'force-dynamic'

/** Issues by key or title, for the parent and link pickers. */
export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'tasks:read')
  if (admin instanceof NextResponse) return admin
  const sp = request.nextUrl.searchParams
  try {
    return NextResponse.json({ issues: await searchIssues((sp.get('q') ?? '').slice(0, 100), { projectId: sp.get('project') || null }) })
  } catch (err) {
    return taskError(err, 'tasks search')
  }
}
