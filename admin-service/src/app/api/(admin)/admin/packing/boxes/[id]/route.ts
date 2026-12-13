import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { packingFail } from '@/lib/packing/http'
import { deleteBox, updateBox } from '@/lib/packing/boxes'
import { readJson } from '@/lib/packing/http'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'packing:write')
  if (admin instanceof NextResponse) return admin
  try {
    const { id } = await params
    const box = await updateBox(id, await readJson(request))
    if (!box) return NextResponse.json({ error: 'Box not found' }, { status: 404 })
    return NextResponse.json({ box })
  } catch (e) {
    return packingFail(e)
  }
}

// A box that packages already used is switched off instead of removed.
export async function DELETE(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'packing:write')
  if (admin instanceof NextResponse) return admin
  try {
    const { id } = await params
    const result = await deleteBox(id)
    if (result === 'missing') return NextResponse.json({ error: 'Box not found' }, { status: 404 })
    return NextResponse.json({ result })
  } catch (e) {
    return packingFail(e)
  }
}
