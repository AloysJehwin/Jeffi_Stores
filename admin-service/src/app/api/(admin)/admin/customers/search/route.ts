import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryMany } from '@/lib/shared/db'
import { buildSearchClause } from '@/lib/catalog/search'

export async function GET(request: NextRequest) {
  try {
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'customers:read'))
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

    const q = new URL(request.url).searchParams.get('q')?.trim() || ''
    if (q.length < 2) return NextResponse.json({ results: [] })

    const sc = buildSearchClause(q, ["u.first_name || ' ' || u.last_name", 'u.email', 'u.phone', 'cp.company_name', 'bp.company_name'], 1)

    const rows = await queryMany<any>(
      `SELECT DISTINCT ON (u.id)
         u.id, (u.first_name || ' ' || u.last_name) AS full_name, u.email, u.phone,
         COALESCE(NULLIF(cp.company_name, ''), bp.company_name) AS company_name,
         -- A business account keeps its GSTIN on the business profile.
         COALESCE(NULLIF(cp.gst_number, ''), bp.gst_number) AS gst_number,
         a.full_name AS addr_name, a.address_line1, a.address_line2, a.city, a.state, a.postal_code, a.country, a.country_code
       FROM users u
       LEFT JOIN customer_profiles cp ON cp.user_id = u.id
       LEFT JOIN business_profiles bp ON bp.user_id = u.id
       LEFT JOIN addresses a ON a.user_id = u.id AND a.is_default = true
       WHERE u.is_guest = false AND ${sc.clause}
       ORDER BY u.id ASC
       LIMIT 10`,
      sc.params
    )

    return NextResponse.json({ results: rows || [] })
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Failed' }, { status: 500 })
  }
}
