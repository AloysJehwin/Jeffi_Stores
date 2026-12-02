import { NextRequest, NextResponse } from 'next/server'
import { outreachGuard } from '@controller/lib/outreach/guard'
import { publishWorkflow } from '@controller/lib/outreach/workflows/store'
import { failure, UUID, type IdCtx } from '../../_shared'

export const dynamic = 'force-dynamic'

// POST → freezes the draft as a new version; an invalid graph is refused (400 with the issues).
export async function POST(req: NextRequest, { params }: IdCtx) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: 'Invalid workflow id' }, { status: 400 })
  try {
    return NextResponse.json(await publishWorkflow(id, admin), { status: 201 })
  } catch (e) {
    return failure(e)
  }
}
