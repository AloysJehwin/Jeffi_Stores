import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { lineSuggestions, searchForLine } from '@/lib/finance/bank-reconciliation/engine'
import { fail, isUuid } from '@/lib/finance/bank-reconciliation/http'

export const dynamic = 'force-dynamic'

// GET — records that could settle this line, best first. With ?q= it searches instead (order number,
// supplier, UTR, settlement id or an amount) for linking by hand.
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'financial:read')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!isUuid(id)) return fail('not_found')
  const q = request.nextUrl.searchParams.get('q')
  if (q !== null) {
    const records = await searchForLine(id, q)
    return records ? NextResponse.json({ records }) : fail('not_found')
  }
  const suggestions = await lineSuggestions(id)
  return suggestions ? NextResponse.json({ suggestions }) : fail('not_found')
}
