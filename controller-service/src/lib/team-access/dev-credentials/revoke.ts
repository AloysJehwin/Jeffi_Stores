import { query } from '@/lib/shared/db'

// Taking signed-in terminals away (member changes and the reconcile loop). Database only.

/** Every terminal of a member, and any approval of theirs a terminal has not collected yet. */
export async function revokeMemberDevices(userId: string, reason: string): Promise<number> {
  const r = await query(`UPDATE team_dev_tokens SET revoked_at = now(), revoked_reason = $2 WHERE user_id = $1 AND revoked_at IS NULL`, [userId, reason.slice(0, 100)])
  await query(`UPDATE team_dev_logins SET status = 'denied' WHERE approved_by = $1 AND status = 'approved'`, [userId])
  return r?.rowCount ?? 0
}

/** The reconcile loop's catch-all: nobody who is not an active member keeps a terminal. */
export async function sweepDevices(): Promise<number> {
  const r = await query(
    `UPDATE team_dev_tokens t SET revoked_at = now(), revoked_reason = 'member_inactive' FROM controller_users u
      WHERE u.id = t.user_id AND t.revoked_at IS NULL AND (u.status <> 'active' OR (u.access_expires_at IS NOT NULL AND u.access_expires_at <= now()))`
  )
  return r?.rowCount ?? 0
}
