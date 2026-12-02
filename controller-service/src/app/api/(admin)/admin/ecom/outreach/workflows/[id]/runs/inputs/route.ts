import { NextRequest, NextResponse } from 'next/server'
import { outreachGuard } from '@controller/lib/outreach/guard'
import { requiredRunInputs } from '@controller/lib/outreach/workflows/runs'
import { failure, UUID, type IdCtx } from '../../../_shared'

export const dynamic = 'force-dynamic'

// GET → { fields: { path, label, required, source }[] }: everything a real run carries, which a test must carry too.
export async function GET(req: NextRequest, { params }: IdCtx) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: 'Invalid workflow id' }, { status: 400 })
  try {
    return NextResponse.json(await requiredRunInputs(id))
  } catch (e) {
    return failure(e)
  }
}
