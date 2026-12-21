import { NextRequest, NextResponse } from 'next/server'
import { ownerApi } from '@controller/lib/ecom/owner-api'
import { computeSpecEnabled } from '@controller/lib/compute/catalog'
import { partnerForOwner } from '@controller/lib/partners/queries'
import { ecomComponentEntries } from '@controller/lib/search/components'

export const dynamic = 'force-dynamic'

// The console's component links (?tenant=<slug>&l=<locale>): sections and fields of the pages its nav shows for that store.
export async function GET(request: NextRequest) {
  const ctx = await ownerApi(request)
  if (ctx instanceof NextResponse) return ctx
  try {
    const flags = [...(computeSpecEnabled() ? ['compute'] : []), ...((await partnerForOwner(ctx.owner.id)) ? ['partner'] : [])]
    const entries = await ecomComponentEntries(ctx.tenant.service_types ?? ['store'], flags)
    return NextResponse.json({ entries }, { headers: { 'Cache-Control': 'private, max-age=300' } })
  } catch {
    return NextResponse.json({ entries: [] }, { status: 500 })
  }
}
