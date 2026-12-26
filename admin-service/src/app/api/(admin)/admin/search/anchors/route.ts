import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { adminComponentEntries } from '@/lib/admin/search/components'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'

export const dynamic = 'force-dynamic'

// The component level of the global search (sections and fields with their #c= links), for the pages and tabs this
// admin can open: any admin, each entry gated by the admin's own scopes as the sidebar is.
export async function GET(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    const region = await getStoreRegion().catch(() => INDIA_REGION)
    const entries = await adminComponentEntries({ role: admin.role || '', scopes: admin.scopes || [], lockedScopes: admin.lockedScopes, region })
    // The client adds ?l=<locale>, so a language change is not served from this cache.
    return NextResponse.json({ entries }, { headers: { 'Cache-Control': 'private, max-age=300' } })
  } catch {
    return NextResponse.json({ entries: [] }, { status: 500 })
  }
}
