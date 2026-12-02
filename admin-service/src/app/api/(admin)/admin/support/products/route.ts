import { NextRequest, NextResponse } from 'next/server'
import { adminFor } from '@/lib/support/http'
import { productSearch } from '@/lib/support/inbox/api/ops'

export const dynamic = 'force-dynamic'

// Catalog search for the send-product picker (price and stock from the catalog).
export async function GET(request: NextRequest) {
  const admin = await adminFor(request, 'customers:read')
  if (admin instanceof NextResponse) return admin
  return productSearch(request)
}
