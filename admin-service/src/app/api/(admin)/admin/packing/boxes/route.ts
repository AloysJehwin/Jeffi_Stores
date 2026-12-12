import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { packingFail } from '@/lib/packing/http'
import { createBox, listBoxes } from '@/lib/packing/boxes'
import { readJson } from '@/lib/packing/http'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'packing:read')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json({ boxes: await listBoxes() })
  } catch (e) {
    return packingFail(e)
  }
}

export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'packing:write')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json({ box: await createBox(await readJson(request)) }, { status: 201 })
  } catch (e) {
    return packingFail(e)
  }
}
