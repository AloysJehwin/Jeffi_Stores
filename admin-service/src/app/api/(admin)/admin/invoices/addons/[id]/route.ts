import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { deleteDocumentAddon, updateDocumentAddon } from '@/lib/documents/addons'
import { documentAddonError, normaliseDocumentAddon } from '@/lib/documents/addons-shared'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

type Ctx = { params: Promise<{ id: string }> }

// Full replace: the body is the whole add-on.
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, null)
  if (admin instanceof NextResponse) return admin
  if (!(hasScope(admin.role, admin.scopes, 'invoices:write') || hasScope(admin.role, admin.scopes, 'quotations:write'))) {
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  }
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
  const input = normaliseDocumentAddon(await request.json().catch(() => null))
  const bad = documentAddonError(input)
  if (bad) return NextResponse.json({ error: bad }, { status: 400 })
  const addon = await updateDocumentAddon(id, input)
  if (!addon) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({ addon })
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, null)
  if (admin instanceof NextResponse) return admin
  if (!(hasScope(admin.role, admin.scopes, 'invoices:write') || hasScope(admin.role, admin.scopes, 'quotations:write'))) {
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  }
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
  if (!(await deleteDocumentAddon(id))) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({ ok: true })
}
