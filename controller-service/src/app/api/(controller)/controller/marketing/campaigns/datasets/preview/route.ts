import { NextRequest, NextResponse } from 'next/server'
import { failure, marketingGuard, originRequest } from '@controller/lib/ecom-campaigns/api'
import { previewOrigin } from '@controller/lib/ecom-campaigns/datasets'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

// POST (same body as creating a dataset) → { preview: { headers, mapping, total, valid, invalid, duplicates, suppressed, rows, errors, tabs? } }. Nothing is saved.
export async function POST(req: NextRequest) {
  const me = await marketingGuard(req, 'read')
  if (me instanceof NextResponse) return me
  try {
    const o = await originRequest(req)
    return NextResponse.json({ preview: await previewOrigin(o.origin, o.mapping, o.defaultConsent) })
  } catch (e) {
    return failure(e, 'preview dataset')
  }
}
