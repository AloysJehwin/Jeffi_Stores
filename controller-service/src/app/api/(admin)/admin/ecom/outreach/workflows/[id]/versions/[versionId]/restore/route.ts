import { NextRequest, NextResponse } from 'next/server'
import { outreachGuard } from '@controller/lib/outreach/guard'
import { restoreVersion } from '@controller/lib/outreach/workflows/store'
import { failure, UUID } from '../../../../_shared'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ id: string; versionId: string }> }

// POST → { workflow, validation }: copies a published version back into the draft.
export async function POST(req: NextRequest, { params }: Ctx) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const { id, versionId } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: await controllerApi('invalidWorkflowId') }, { status: 400 })
  if (!UUID.test(versionId)) return NextResponse.json({ error: 'Invalid version id' }, { status: 400 })
  try {
    return NextResponse.json(await restoreVersion(id, versionId, admin))
  } catch (e) {
    return failure(e)
  }
}
