import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { taskError } from '@/lib/tasks/api'
import { setWatching } from '@/lib/tasks/watchers'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ ref: string }> }

// The caller's own watch, so reading tasks is enough.

export async function POST(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'tasks:read')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json(await setWatching(admin.adminId, (await params).ref, true))
  } catch (err) {
    return taskError(err, 'tasks watch')
  }
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'tasks:read')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json(await setWatching(admin.adminId, (await params).ref, false))
  } catch (err) {
    return taskError(err, 'tasks unwatch')
  }
}
