import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { InstagramDeleteError, deleteInstagramPost } from '@/lib/social/instagram-delete'
import { socialOwner } from '@/lib/social/owner'

export const dynamic = 'force-dynamic'

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'social:write')
  if (admin instanceof NextResponse) return admin
  try {
    await deleteInstagramPost(await socialOwner(admin), (await params).id)
    return NextResponse.json({ ok: true })
  } catch (err) {
    if (err instanceof InstagramDeleteError) return NextResponse.json({ error: err.message, code: err.code }, { status: err.status })
    throw err
  }
}
