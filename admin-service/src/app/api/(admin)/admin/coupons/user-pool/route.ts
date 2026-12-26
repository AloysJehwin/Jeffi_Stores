import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryMany } from '@/lib/shared/db'
import { CUSTOMER_SEGMENTS } from '@/lib/filters/entities/customers'

export const dynamic = 'force-dynamic'

interface UserRow {
  id: string
  full_name: string
  email: string
}

export async function GET(req: NextRequest) {
  try {
    const admin = await authenticateAdmin(req)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'customers:read'))
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

    const { searchParams } = new URL(req.url)
    const mode = searchParams.get('mode') || 'all'
    const segment = searchParams.get('segment')
    const scoreMin = searchParams.get('score_min')
    const scoreMax = searchParams.get('score_max')

    let rows: UserRow[] = []

    if (mode === 'all') {
      rows = await queryMany<UserRow>(
        `SELECT u.id,
                TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')) AS full_name,
                u.email
         FROM users u
         WHERE u.is_active = TRUE AND u.is_guest = FALSE AND u.email IS NOT NULL
         ORDER BY u.first_name ASC
         LIMIT 2000`,
        []
      )
    } else if (mode === 'segment' && segment) {
      // The segments of the customers list.
      const segCondition = Object.keys(CUSTOMER_SEGMENTS).includes(segment) && CUSTOMER_SEGMENTS[segment]
      if (!segCondition) return NextResponse.json({ error: 'Unknown segment' }, { status: 400 })

      rows = await queryMany<UserRow>(
        `SELECT u.id,
                TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')) AS full_name,
                u.email
         FROM users u
         WHERE u.is_active = TRUE AND u.is_guest = FALSE AND u.email IS NOT NULL
           AND ${segCondition}
         ORDER BY u.first_name ASC
         LIMIT 2000`,
        []
      )
    } else if (mode === 'score') {
      const min = scoreMin != null ? parseInt(scoreMin, 10) : 0
      const max = scoreMax != null ? parseInt(scoreMax, 10) : 100

      rows = await queryMany<UserRow>(
        `SELECT u.id,
                TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')) AS full_name,
                u.email
         FROM users u
         JOIN customer_health ch ON ch.user_id = u.id
         WHERE u.is_active = TRUE AND u.is_guest = FALSE AND u.email IS NOT NULL
           AND ch.score >= $1 AND ch.score < $2
         ORDER BY ch.score DESC
         LIMIT 2000`,
        [min, max]
      )
    } else {
      return NextResponse.json({ error: 'Invalid mode' }, { status: 400 })
    }

    return NextResponse.json({ users: rows, count: rows.length })
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Failed' }, { status: 500 })
  }
}
