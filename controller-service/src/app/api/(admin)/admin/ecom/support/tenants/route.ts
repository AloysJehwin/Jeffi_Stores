import { NextRequest, NextResponse } from 'next/server'
import { supportGate } from '@controller/lib/owner-support/access'
import { searchTenants } from '@controller/lib/owner-support/store'

export const dynamic = 'force-dynamic'

/** Stores for the inline search dropdown: by name, slug or owner email; the newest when q is empty. */
export async function GET(request: NextRequest) {
  const p = await supportGate(request, 'read')
  if (p instanceof NextResponse) return p
  const q = (request.nextUrl.searchParams.get('q') ?? '').trim().slice(0, 80)
  return NextResponse.json({ tenants: await searchTenants(q) })
}
