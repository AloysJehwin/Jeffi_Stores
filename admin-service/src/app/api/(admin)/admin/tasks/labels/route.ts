import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { taskError } from '@/lib/tasks/api'
import { listLabels } from '@/lib/tasks/lookup'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'tasks:read')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json({ labels: await listLabels((request.nextUrl.searchParams.get('q') ?? '').slice(0, 50)) })
  } catch (err) {
    return taskError(err, 'tasks labels')
  }
}
