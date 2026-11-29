import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { searchAdminEntities } from '@/lib/admin/search/entities'

export const dynamic = 'force-dynamic'

// Records for the admin global search (Cmd/Ctrl+K). Each entity type is gated on its own read scope.
export async function GET(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const q = request.nextUrl.searchParams.get('q')?.trim().slice(0, 100) || ''
  try {
    const groups = await searchAdminEntities(q, admin.role, admin.scopes || [])
    return NextResponse.json({ groups })
  } catch {
    return NextResponse.json({ groups: [] }, { status: 500 })
  }
}
