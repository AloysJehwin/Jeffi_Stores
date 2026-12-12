import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { packingFail } from '@/lib/packing/http'
import { readJson } from '@/lib/packing/http'
import { getPackingSettings, savePackingSettings } from '@/lib/packing/settings'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'packing:read')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json({ settings: await getPackingSettings() })
  } catch (e) {
    return packingFail(e)
  }
}

export async function PUT(request: NextRequest) {
  const admin = await requireAdminScope(request, 'packing:write')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json({ settings: await savePackingSettings(await readJson(request)) })
  } catch (e) {
    return packingFail(e)
  }
}
