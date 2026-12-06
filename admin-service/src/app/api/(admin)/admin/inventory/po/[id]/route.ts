import { NextRequest, NextResponse } from 'next/server'
import { proxyAdminDocs } from '@/lib/documents/proxy'
import { localizeForStaff, STAFF_PRODUCT_LINE } from '@/lib/i18n/content/staff'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const res = await proxyAdminDocs(request, `/admin/inventory/po/${id}`, 'inventory:read')
  // ?view=1 is the read-only view: product names in the staff member's language. Receiving reads the source.
  if (new URL(request.url).searchParams.get('view') !== '1' || !res.ok) return res
  const body = await res.json()
  return NextResponse.json({ ...body, items: await localizeForStaff(body.items ?? [], STAFF_PRODUCT_LINE) })
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return proxyAdminDocs(request, `/admin/inventory/po/${id}`, 'inventory:write')
}
