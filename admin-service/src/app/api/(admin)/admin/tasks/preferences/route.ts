import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { parseBody, taskError } from '@/lib/tasks/api'
import { getPreferences, updatePreferences } from '@/lib/tasks/preferences'
import { PreferencesSchema } from '@/lib/tasks/schemas'

export const dynamic = 'force-dynamic'

// The caller's own settings, so reading tasks is enough.

export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'tasks:read')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json(await getPreferences(admin.adminId))
  } catch (err) {
    return taskError(err, 'tasks preferences')
  }
}

export async function PATCH(request: NextRequest) {
  const admin = await requireAdminScope(request, 'tasks:read')
  if (admin instanceof NextResponse) return admin
  const body = await parseBody(request, PreferencesSchema)
  if (!body.ok) return body.res
  try {
    return NextResponse.json(await updatePreferences(admin.adminId, body.data))
  } catch (err) {
    return taskError(err, 'tasks preferences update')
  }
}
