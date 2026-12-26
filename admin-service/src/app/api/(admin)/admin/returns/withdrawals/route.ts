import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryMany, queryOne } from '@/lib/shared/db'
import { adminApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

const PAGE_SIZE = 50
const STATUS = { open: 'WHERE w.handled_at IS NULL', handled: 'WHERE w.handled_at IS NOT NULL', all: '' }
type Status = keyof typeof STATUS

interface WithdrawalRow {
  id: string
  order_id: string | null
  order_number: string | null
  full_name: string
  order_reference: string
  items: string | null
  email: string | null
  received_at: string
  handled_at: string | null
  handled_by_name: string | null
}

// Declarations from a store in Europe's withdrawal page, newest first: ?status=open|handled|all, ?page.
export async function GET(request: NextRequest) {
  try {
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!['returns:read', 'orders:read'].some(s => hasScope(admin.role, admin.scopes, s))) {
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
    }
    const sp = new URL(request.url).searchParams
    const status = sp.get('status') || 'open'
    if (!Object.hasOwn(STATUS, status)) return NextResponse.json({ error: await adminApi('invalidRequest') }, { status: 400 })
    const where = STATUS[status as Status]
    const page = Math.max(1, parseInt(sp.get('page') || '1', 10) || 1)
    const [rows, counted] = await Promise.all([
      queryMany<WithdrawalRow>(
        `SELECT w.id::text AS id, w.order_id::text AS order_id, o.order_number, w.full_name, w.order_reference, w.items, w.email,
                w.received_at, w.handled_at,
                COALESCE(NULLIF(TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')), ''), u.email) AS handled_by_name
           FROM withdrawal_requests w
           LEFT JOIN orders o ON o.id = w.order_id
           LEFT JOIN admins a ON a.id = w.handled_by
           LEFT JOIN users u ON u.id = a.user_id
          ${where}
          ORDER BY w.received_at DESC
          LIMIT $1 OFFSET $2`,
        [PAGE_SIZE, (page - 1) * PAGE_SIZE]
      ),
      queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM withdrawal_requests w ${where}`),
    ])
    const total = counted?.n ?? rows.length
    return NextResponse.json({ withdrawals: rows, total, page, hasMore: (page - 1) * PAGE_SIZE + rows.length < total })
  } catch (err) {
    console.error('[withdrawals]', err)
    return NextResponse.json({ error: await adminApi('failedToLoadWithdrawals') }, { status: 500 })
  }
}
