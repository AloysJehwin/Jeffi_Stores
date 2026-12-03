import { NextRequest, NextResponse } from 'next/server'
import { outreachGuard } from '@controller/lib/outreach/guard'
import { deleteSecret } from '@controller/lib/outreach/workflows/secrets'
import { failure, UUID, type IdCtx } from '../../_shared'

export const dynamic = 'force-dynamic'

// Removes a secret; 404 when it does not exist.
export async function DELETE(req: NextRequest, { params }: IdCtx) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: 'Invalid secret id' }, { status: 400 })
  try {
    return (await deleteSecret(id, admin)) ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'Secret not found' }, { status: 404 })
  } catch (e) {
    return failure(e)
  }
}
