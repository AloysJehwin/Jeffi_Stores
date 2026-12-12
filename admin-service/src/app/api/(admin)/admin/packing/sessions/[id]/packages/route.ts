import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { packingFail } from '@/lib/packing/http'
import { readJson } from '@/lib/packing/http'
import { savePackages } from '@/lib/packing/packages'

export const dynamic = 'force-dynamic'

// PUT /api/admin/packing/sessions/[id]/packages { packages: [{ id?, boxId?, lengthCm?, ..., weightGrams?, awbNumber?, items? }] }
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'packing:write')
  if (admin instanceof NextResponse) return admin
  try {
    const { id } = await params
    const b = await readJson(request)
    if (!Array.isArray(b.packages)) return NextResponse.json({ error: 'packages required' }, { status: 400 })
    return NextResponse.json({ packages: await savePackages(id, b.packages) })
  } catch (e) {
    return packingFail(e)
  }
}
