import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { packingFail } from '@/lib/packing/http'
import { readJson } from '@/lib/packing/http'
import { lookupOrderCode } from '@/lib/packing/sessions'

export const dynamic = 'force-dynamic'

// POST /api/admin/packing/lookup { code }: an order number, invoice number or AWB. Changes nothing, but
// it is the scan box of the bench, so it takes the same write scope as scan/resolve.
export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'packing:write')
  if (admin instanceof NextResponse) return admin
  try {
    const b = await readJson(request)
    const code = typeof b.code === 'string' ? b.code.trim() : ''
    if (!code) return NextResponse.json({ error: 'code required' }, { status: 400 })
    const found = await lookupOrderCode(code)
    if (!found) return NextResponse.json({ error: 'No order for that code' }, { status: 404 })
    return NextResponse.json(found)
  } catch (e) {
    return packingFail(e)
  }
}
