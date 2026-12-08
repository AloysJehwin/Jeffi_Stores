import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { SUGGEST_HANDLERS, SUGGEST_PAGE, canSuggest } from '@/lib/admin/suggest-queries'
import { PRODUCTS_ENTITY } from '@/lib/filters/entities/products'

export const dynamic = 'force-dynamic'

const MAX_PAGE = 50
const MAX_OFFSET = 5000
// Product line pickers narrow by the product list's filters (`field` = their Name / SKU mode).
const FILTERED_TYPES = new Set(['line_items', 'po_line_items', 'admin_line_items'])

const int = (v: string | null, fallback: number, max: number) => {
  const n = Number.parseInt(v ?? '', 10)
  return Number.isFinite(n) && n >= 0 ? Math.min(n, max) : fallback
}

export async function GET(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  try {
    const sp = request.nextUrl.searchParams
    const q = sp.get('q')?.trim() || ''
    const type = sp.get('type') || ''

    if (q.length < 2 || !SUGGEST_HANDLERS[type]) {
      return NextResponse.json({ items: [], hasMore: false })
    }
    if (!canSuggest(admin.role, admin.scopes, type)) {
      return NextResponse.json({ items: [], hasMore: false }, { status: 403 })
    }

    const limit = Math.max(1, int(sp.get('limit'), SUGGEST_PAGE, MAX_PAGE))
    const offset = int(sp.get('offset'), 0, MAX_OFFSET)
    const f = sp.get('field')
    const field = f === 'name' || f === 'sku' ? f : undefined
    let filters: Record<string, string> | undefined
    if (FILTERED_TYPES.has(type)) {
      filters = PRODUCTS_ENTITY.custom?.normalize(sp) ?? {}
      delete filters.is_active
    }

    // One extra row tells the client whether another page exists.
    const rows = await SUGGEST_HANDLERS[type](q, { limit: limit + 1, offset, field, filters })
    return NextResponse.json({ items: rows.slice(0, limit), hasMore: rows.length > limit })
  } catch (err) {
    return NextResponse.json({ items: [], hasMore: false }, { status: 500 })
  }
}
