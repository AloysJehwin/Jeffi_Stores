import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { countDocumentAddons, createDocumentAddon, listDocumentAddons } from '@/lib/documents/addons'
import { DOCUMENT_ADDON_MAX, documentAddonError, normaliseDocumentAddon } from '@/lib/documents/addons-shared'

export const dynamic = 'force-dynamic'

// The add-on catalogue quotations, invoices and cash sales pick from; `?active=1` is the picker's list.
export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, null)
  if (admin instanceof NextResponse) return admin
  if (!(hasScope(admin.role, admin.scopes, 'invoices:read') || hasScope(admin.role, admin.scopes, 'quotations:read'))) {
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  }
  const addons = await listDocumentAddons({ activeOnly: request.nextUrl.searchParams.get('active') === '1' })
  return NextResponse.json({ addons })
}

export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, null)
  if (admin instanceof NextResponse) return admin
  if (!(hasScope(admin.role, admin.scopes, 'invoices:write') || hasScope(admin.role, admin.scopes, 'quotations:write'))) {
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  }
  const input = normaliseDocumentAddon(await request.json().catch(() => null))
  const bad = documentAddonError(input)
  if (bad) return NextResponse.json({ error: bad }, { status: 400 })
  if ((await countDocumentAddons()) >= DOCUMENT_ADDON_MAX) return NextResponse.json({ error: 'tooMany' }, { status: 400 })
  const addon = await createDocumentAddon(input)
  return NextResponse.json({ addon }, { status: 201 })
}
