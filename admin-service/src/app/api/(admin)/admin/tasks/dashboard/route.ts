import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { taskError } from '@/lib/tasks/api'
import { getDashboard } from '@/lib/tasks/dashboard'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'tasks:read')
  if (admin instanceof NextResponse) return admin
  const sp = request.nextUrl.searchParams
  const days = Number(sp.get('days') ?? 30)
  try {
    return NextResponse.json(await getDashboard(admin.adminId, { project: sp.get('project')?.slice(0, 64) || null, days: Number.isFinite(days) ? days : 30 }))
  } catch (err) {
    return taskError(err, 'tasks dashboard')
  }
}
