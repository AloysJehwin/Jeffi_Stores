import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne } from '@/lib/shared/db'
import { completeAutoTask } from '@/lib/shared/auto-tasks'
import { adminApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Marks a declaration of withdrawal handled, by whom and when, and closes its task. A second click keeps the first.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'returns:write')) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
    const { id } = await params
    if (!UUID.test(id)) return NextResponse.json({ error: await adminApi('withdrawalNotFound') }, { status: 404 })
    const handled = await queryOne<{ id: string; handled_at: string }>(
      `UPDATE withdrawal_requests SET handled_at = now(), handled_by = $2
        WHERE id = $1 AND handled_at IS NULL
        RETURNING id::text AS id, handled_at`,
      [id, admin.adminId]
    )
    if (handled) {
      await completeAutoTask('review_withdrawal', id, { actorAdminId: admin.adminId })
      return NextResponse.json({ withdrawal: handled })
    }
    const before = await queryOne<{ id: string; handled_at: string }>(`SELECT id::text AS id, handled_at FROM withdrawal_requests WHERE id = $1`, [id])
    if (!before) return NextResponse.json({ error: await adminApi('withdrawalNotFound') }, { status: 404 })
    return NextResponse.json({ withdrawal: before })
  } catch (err) {
    console.error('[withdrawals] handled', err)
    return NextResponse.json({ error: await adminApi('failedToUpdateWithdrawal') }, { status: 500 })
  }
}
