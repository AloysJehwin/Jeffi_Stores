import { NextRequest, NextResponse } from 'next/server'
import { adminFor } from '@/lib/support/http'
import { searchCatalog } from '@/lib/support/inbox/catalog'

export const dynamic = 'force-dynamic'

// Catalog search for the send-product picker (price and stock from the catalog).
export async function GET(request: NextRequest) {
  try {
    const admin = await adminFor(request, 'customers:read')
    if (admin instanceof NextResponse) return admin
    return NextResponse.json({ products: await searchCatalog(request.nextUrl.searchParams.get('q') ?? '', 10) })
  } catch (err) {
    console.error('[support] products GET', err)
    return NextResponse.json({ error: 'Search failed' }, { status: 500 })
  }
}
