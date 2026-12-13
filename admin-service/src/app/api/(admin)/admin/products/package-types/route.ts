import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { packingFail } from '@/lib/packing/http'
import { listBoxes } from '@/lib/packing/boxes'

export const dynamic = 'force-dynamic'

// The package types a product can pick: the active catalogue rows that have a code.
export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'products:read')
  if (admin instanceof NextResponse) return admin
  try {
    const rows = await listBoxes({ activeOnly: true })
    const packageTypes = rows
      .filter(b => b.code)
      .map(b => ({ code: b.code, name: b.name, kind: b.kind, lengthCm: b.lengthCm, breadthCm: b.breadthCm, heightCm: b.heightCm, maxWeightGrams: b.maxWeightGrams }))
    return NextResponse.json({ packageTypes })
  } catch (e) {
    return packingFail(e)
  }
}
