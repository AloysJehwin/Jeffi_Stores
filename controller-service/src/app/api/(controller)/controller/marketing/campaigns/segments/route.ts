import { NextRequest, NextResponse } from 'next/server'
import { body, failure, marketingGuard } from '@controller/lib/ecom-campaigns/api'
import { fieldCatalog, listSegments, saveSegment } from '@controller/lib/ecom-campaigns/segments'

export const dynamic = 'force-dynamic'

const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 50) : [])

// GET ?datasets=<id,id> → { segments, catalog } (the fields, tags and cities rules can filter on). POST { name, description?, dataset_ids, rules } → { segment }.
export async function GET(req: NextRequest) {
  const me = await marketingGuard(req, 'read')
  if (me instanceof NextResponse) return me
  try {
    const scope = (req.nextUrl.searchParams.get('datasets') ?? '').split(',').filter(Boolean)
    const [segments, catalog] = await Promise.all([listSegments(), fieldCatalog(scope)])
    return NextResponse.json({ segments, catalog })
  } catch (e) {
    return failure(e, 'list segments')
  }
}

export async function POST(req: NextRequest) {
  const me = await marketingGuard(req, 'write')
  if (me instanceof NextResponse) return me
  try {
    const b = await body(req)
    const name = typeof b.name === 'string' ? b.name.trim() : ''
    if (!name) return NextResponse.json({ error: 'Name the segment' }, { status: 400 })
    const segment = await saveSegment(null, { name, description: typeof b.description === 'string' ? b.description.slice(0, 500) : null, dataset_ids: ids(b.dataset_ids), rules: b.rules }, me.userId)
    return NextResponse.json({ segment }, { status: 201 })
  } catch (e) {
    return failure(e, 'create segment')
  }
}
