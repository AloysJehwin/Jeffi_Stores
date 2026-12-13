import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { packingFail } from '@/lib/packing/http'
import { adminName } from '@/lib/packing/http'
import { storePhoto } from '@/lib/packing/photos'
import { sessionPhotos } from '@/lib/packing/sessions'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

// GET /api/admin/packing/sessions/[id]/photos: presigned, the objects are private
export async function GET(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'packing:read')
  if (admin instanceof NextResponse) return admin
  try {
    const { id } = await params
    return NextResponse.json({ photos: await sessionPhotos(id) })
  } catch (e) {
    return packingFail(e)
  }
}

// POST multipart: file, kind? (proof|sealed|damage|label), packageId?
export async function POST(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'packing:write')
  if (admin instanceof NextResponse) return admin
  try {
    const { id } = await params
    const form = await request.formData().catch(() => null)
    const file = form?.get('file')
    if (!file || typeof file === 'string') return NextResponse.json({ error: 'file required' }, { status: 400 })
    const photo = await storePhoto(
      id,
      { adminId: admin.adminId, name: adminName(admin) },
      { buffer: Buffer.from(await file.arrayBuffer()), type: file.type },
      { kind: String(form?.get('kind') ?? ''), packageId: (form?.get('packageId') as string) || null }
    )
    return NextResponse.json({ photo }, { status: 201 })
  } catch (e) {
    return packingFail(e)
  }
}
