import { NextRequest, NextResponse } from 'next/server'
import { body, failure, marketingGuard, notFound, UUID } from '@controller/lib/ecom-campaigns/api'
import { audienceStats, deleteSegment, getSegment, saveSegment } from '@controller/lib/ecom-campaigns/segments'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

// GET → { segment, stats }. PATCH { name, description?, dataset_ids, rules } → { segment }. DELETE (campaigns using it are left without a segment).
export async function GET(req: NextRequest, { params }: Ctx) {
  const me = await marketingGuard(req, 'read')
  if (me instanceof NextResponse) return me
  try {
    const { id } = await params
    const segment = UUID.test(id) ? await getSegment(id) : null
    if (!segment) return notFound()
    return NextResponse.json({ segment, stats: await audienceStats(segment.dataset_ids, segment.rules) })
  } catch (e) {
    return failure(e, 'get segment')
  }
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const me = await marketingGuard(req, 'write')
  if (me instanceof NextResponse) return me
  try {
    const { id } = await params
    const prev = UUID.test(id) ? await getSegment(id) : null
    if (!prev) return notFound()
    const b = await body(req)
    const name = typeof b.name === 'string' && b.name.trim() ? b.name.trim() : prev.name
    const segment = await saveSegment(id, {
      name,
      description: typeof b.description === 'string' ? b.description.slice(0, 500) : prev.description,
      dataset_ids: Array.isArray(b.dataset_ids) ? b.dataset_ids.filter((x: unknown): x is string => typeof x === 'string').slice(0, 50) : prev.dataset_ids,
      rules: b.rules !== undefined ? b.rules : prev.rules,
    }, me.userId)
    return NextResponse.json({ segment })
  } catch (e) {
    return failure(e, 'update segment')
  }
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const me = await marketingGuard(req, 'write')
  if (me instanceof NextResponse) return me
  try {
    const { id } = await params
    return UUID.test(id) && (await deleteSegment(id)) ? NextResponse.json({ ok: true }) : notFound()
  } catch (e) {
    return failure(e, 'delete segment')
  }
}
