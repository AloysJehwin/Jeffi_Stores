import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { taskError } from '@/lib/tasks/api'
import { getBoard } from '@/lib/tasks/board'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'tasks:read')
  if (admin instanceof NextResponse) return admin
  const sp = request.nextUrl.searchParams
  const text = (name: string) => sp.get(name)?.slice(0, 100) ?? null
  try {
    const board = await getBoard(admin.adminId, {
      project: text('project'),
      sprint: text('sprint'),
      assignee: text('assignee'),
      type: text('type'),
      priority: text('priority'),
      label: text('label'),
      q: text('q'),
      mine: sp.get('mine') === '1',
      recent: sp.get('recent') === '1',
    })
    return NextResponse.json(board)
  } catch (err) {
    return taskError(err, 'tasks board')
  }
}
