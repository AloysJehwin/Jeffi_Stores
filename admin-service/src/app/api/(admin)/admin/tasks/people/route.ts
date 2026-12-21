import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { taskError } from '@/lib/tasks/api'
import { listPeople } from '@/lib/tasks/lookup'

export const dynamic = 'force-dynamic'

/** Active admins who can read tasks; `me` is the caller (for "Assign to me"). */
export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'tasks:read')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json({ people: await listPeople(), me: admin.adminId })
  } catch (err) {
    return taskError(err, 'tasks people')
  }
}
