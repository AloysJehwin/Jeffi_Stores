import { NextRequest, NextResponse } from 'next/server'
import { requireController } from '@/lib/controller-auth/gate'
import { storeUpload } from '@controller/lib/team-hub'
import { teamError } from '@/lib/team-hub/api'

export const dynamic = 'force-dynamic'

// Uploads one file for a message (type, size and magic bytes are checked); the message then carries the returned key. Readers get signed links.
export async function POST(request: NextRequest) {
  const me = await requireController(request, 'collab:write')
  if (me instanceof NextResponse) return me
  const form = await request.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) return NextResponse.json({ error: 'Choose a file' }, { status: 400 })
  try {
    return NextResponse.json({ attachment: await storeUpload(me.userId, file) }, { status: 201 })
  } catch (err) {
    return teamError(err, 'team-hub attachments')
  }
}
