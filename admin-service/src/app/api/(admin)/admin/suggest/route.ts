import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { SUGGEST_HANDLERS, canSuggest } from '@/lib/admin/suggest-queries'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  try {
    const q = request.nextUrl.searchParams.get('q')?.trim() || ''
    const type = request.nextUrl.searchParams.get('type') || ''

    if (q.length < 2 || !SUGGEST_HANDLERS[type]) {
      return NextResponse.json({ items: [] })
    }
    if (!canSuggest(admin.role, admin.scopes, type)) {
      return NextResponse.json({ items: [] }, { status: 403 })
    }

    const items = await SUGGEST_HANDLERS[type](q)
    return NextResponse.json({ items })
  } catch (err) {
    return NextResponse.json({ items: [] }, { status: 500 })
  }
}
