import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { taskError } from '@/lib/tasks/api'
import { listActivity } from '@/lib/tasks/activity'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest, { params }: { params: Promise<{ ref: string }> }) {
  const admin = await requireAdminScope(request, 'tasks:read')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json({ activity: await listActivity((await params).ref) })
  } catch (err) {
    return taskError(err, 'tasks activity')
  }
}
