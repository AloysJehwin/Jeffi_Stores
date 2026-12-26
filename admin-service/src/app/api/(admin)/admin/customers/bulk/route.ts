import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { endCustomerSessions } from '@/lib/auth/auth-sessions'
import { hasScope } from '@/lib/auth/scopes'
import { query } from '@/lib/shared/db'
import { logActivity } from '@/lib/shared/activity'
import { createAutoTask, completeAutoTask } from '@/lib/shared/auto-tasks'
import { adminApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// The customers list's bulk actions: what the single-customer page does, for each selected customer.

const MAX_CUSTOMERS = 500
const ACTIONS = ['activate', 'deactivate', 'flag', 'add_tag', 'remove_tag']

export async function POST(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
  }
  if (!hasScope(admin.role, admin.scopes, 'customers:write')) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
  }

  const body = await request.json().catch(() => ({}))
  const { ids, action } = body
  if (!Array.isArray(ids) || !ids.length || !ACTIONS.includes(action)) {
    return NextResponse.json({ error: await adminApi('invalidRequest') }, { status: 400 })
  }
  if (ids.length > MAX_CUSTOMERS) {
    return NextResponse.json({ error: await adminApi('tooManyCustomers', { max: MAX_CUSTOMERS }) }, { status: 400 })
  }
  const tag = String(body.tag || '').trim().toLowerCase().slice(0, 60)
  if (action.endsWith('_tag') && !tag) {
    return NextResponse.json({ error: await adminApi('tagIsRequired') }, { status: 400 })
  }
  const reason = String(body.reason || '').trim().slice(0, 500)
  const actorId = admin.adminId

  try {
    let sql: string
    let params: unknown[] = [ids]
    let after: (userId: string) => Promise<unknown>

    if (action === 'flag') {
      sql = `UPDATE users SET is_flagged = true, is_active = false, flag_reason = $2 WHERE id = ANY($1::uuid[]) RETURNING id`
      params = [ids, reason || 'Flagged by admin']
      after = userId =>
        Promise.allSettled([
          logActivity({ userId, actorId, kind: 'flagged', summary: `Account flagged${reason ? `: ${reason}` : ''}`, metadata: { reason: reason || null } }),
          createAutoTask({
            userId,
            sourceKind: 'review_flagged',
            sourceRefId: userId,
            title: 'Review flagged account',
            description: reason || 'Account was flagged. Investigate and decide whether to keep flagged or reactivate.',
            priority: 'urgent',
            dueInDays: 0,
          }),
        ])
    } else if (action === 'deactivate') {
      sql = `UPDATE users SET is_active = false WHERE id = ANY($1::uuid[]) RETURNING id`
      after = userId => logActivity({ userId, actorId, kind: 'profile_updated', summary: 'Account deactivated' })
    } else if (action === 'activate') {
      sql = `UPDATE users SET is_active = true, is_flagged = false, flag_reason = null WHERE id = ANY($1::uuid[]) RETURNING id`
      after = userId =>
        Promise.allSettled([
          logActivity({ userId, actorId, kind: 'unflagged', summary: 'Account reactivated' }),
          completeAutoTask('review_flagged', userId, { actorAdminId: actorId }),
        ])
    } else if (action === 'add_tag') {
      sql = `INSERT INTO customer_tags (user_id, tag, created_by)
             SELECT id, $2, $3 FROM users WHERE id = ANY($1::uuid[])
             ON CONFLICT (user_id, tag) DO NOTHING RETURNING user_id AS id`
      params = [ids, tag, actorId]
      after = userId => logActivity({ userId, actorId, kind: 'tag_added', summary: `Tag "${tag}" added`, metadata: { tag } })
    } else {
      sql = `DELETE FROM customer_tags WHERE user_id = ANY($1::uuid[]) AND tag = $2 RETURNING user_id AS id`
      params = [ids, tag]
      after = userId => logActivity({ userId, actorId, kind: 'tag_removed', summary: `Tag "${tag}" removed`, metadata: { tag } })
    }

    const changed = (await query<{ id: string }>(sql, params as any[])).rows.map(r => r.id)
    const signsOut = action === 'flag' || action === 'deactivate'
    // A few at a time: the session, timeline and task writes must not take the whole pool.
    for (let i = 0; i < changed.length; i += 8) {
      await Promise.allSettled(
        changed.slice(i, i + 8).map(async userId => {
          if (signsOut) await endCustomerSessions(userId).catch(err => console.error('[route]', err))
          await after(userId)
        })
      )
    }
    return NextResponse.json({ success: true, updated: changed.length })
  } catch (err) {
    console.error('[route]', err)
    return NextResponse.json({ error: await adminApi('internalServerError') }, { status: 500 })
  }
}
