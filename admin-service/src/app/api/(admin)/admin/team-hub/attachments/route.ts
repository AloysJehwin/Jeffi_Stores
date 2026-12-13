import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { teamError } from '@/lib/team-hub/api'
import { storeTeamUpload } from '@/lib/team-hub/uploads'

export const dynamic = 'force-dynamic'

// Uploads one file for a message (type, size and magic bytes are checked); the message then carries the returned key. Readers get signed links.
export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'team_hub:write')
  if (admin instanceof NextResponse) return admin
  const form = await request.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) return NextResponse.json({ error: 'Choose a file' }, { status: 400 })
  try {
    return NextResponse.json({ attachment: await storeTeamUpload(admin.adminId, file) }, { status: 201 })
  } catch (err) {
    return teamError(err, 'team-hub attachments')
  }
}
