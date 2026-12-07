import { NextRequest, NextResponse } from 'next/server'
import { outreachGuard } from '@controller/lib/outreach/guard'
import { deleteConnection, getConnectionView, updateConnection } from '@controller/lib/outreach/workflows/connections'
import { failure, UUID, type IdCtx } from '../../_shared'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// GET → { connection, usedBy }: the workflows whose draft or published graph has an http.request node on it.
export async function GET(req: NextRequest, { params }: IdCtx) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: await controllerApi('invalidConnectionId') }, { status: 400 })
  try {
    const c = await getConnectionView(id)
    if (!c) return NextResponse.json({ error: 'Connection not found' }, { status: 404 })
    const { usedBy, ...connection } = c
    return NextResponse.json({ connection, usedBy })
  } catch (e) {
    return failure(e)
  }
}

// PUT { name?, kind?, secretNames?, settings? } → { connection }.
export async function PUT(req: NextRequest, { params }: IdCtx) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: await controllerApi('invalidConnectionId') }, { status: 400 })
  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body) || !Object.keys(body).length) return NextResponse.json({ error: await controllerApi('nothingToUpdate') }, { status: 400 })
  try {
    return NextResponse.json({ connection: await updateConnection(id, body) })
  } catch (e) {
    return failure(e)
  }
}

// DELETE → { ok }; 409 while a published, active workflow uses it.
export async function DELETE(req: NextRequest, { params }: IdCtx) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: await controllerApi('invalidConnectionId') }, { status: 400 })
  try {
    await deleteConnection(id)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return failure(e)
  }
}
