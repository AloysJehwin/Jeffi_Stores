import { NextRequest, NextResponse } from 'next/server'
import { body, cleanMapping, failure, marketingGuard, notFound, paging, UUID } from '@controller/lib/ecom-campaigns/api'
import { deleteDataset, getDataset, listContacts, remapDataset, updateDataset } from '@controller/lib/ecom-campaigns/datasets'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

// GET ?q&limit&offset → { dataset, contacts: { rows, total } }. PATCH { name?, default_consent?, auto_sync?, mapping? } → { dataset, sync? } (a new mapping re-reads the stored rows). DELETE.
export async function GET(req: NextRequest, { params }: Ctx) {
  const me = await marketingGuard(req, 'read')
  if (me instanceof NextResponse) return me
  try {
    const { id } = await params
    if (!UUID.test(id)) return notFound()
    const dataset = await getDataset(id)
    if (!dataset) return notFound()
    return NextResponse.json({ dataset, contacts: await listContacts(id, paging(req)) })
  } catch (e) {
    return failure(e, 'get dataset')
  }
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const me = await marketingGuard(req, 'write')
  if (me instanceof NextResponse) return me
  try {
    const { id } = await params
    if (!UUID.test(id)) return notFound()
    const b = await body(req)
    const name = typeof b.name === 'string' && b.name.trim() ? b.name.trim().slice(0, 160) : undefined
    const consent = b.default_consent === 'opted_in' || b.default_consent === 'unknown' ? b.default_consent : undefined
    const autoSync = typeof b.auto_sync === 'boolean' ? b.auto_sync : undefined
    const dataset = await updateDataset(id, { name, default_consent: consent, auto_sync: autoSync })
    if (!dataset) return notFound()
    const mapping = cleanMapping(b.mapping)
    if (!mapping) return NextResponse.json({ dataset })
    const sync = await remapDataset(id, mapping)
    return NextResponse.json({ dataset: await getDataset(id), sync })
  } catch (e) {
    return failure(e, 'update dataset')
  }
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const me = await marketingGuard(req, 'write')
  if (me instanceof NextResponse) return me
  try {
    const { id } = await params
    return UUID.test(id) && (await deleteDataset(id)) ? NextResponse.json({ ok: true }) : notFound()
  } catch (e) {
    return failure(e, 'delete dataset')
  }
}
