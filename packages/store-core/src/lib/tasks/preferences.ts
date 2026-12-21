import { one, pool } from './sql'
import type { BoardConfig, DashboardConfig, TaskPreferences } from './types'

// One admin's task settings; no row means the table defaults.

export const DEFAULT_PREFERENCES: TaskPreferences = {
  emailAssign: true,
  emailMention: true,
  emailComment: true,
  emailStatus: false,
  emailDue: true,
  digest: true,
  digestHour: 9,
  dashboard: {},
  board: {},
}

const toPrefs = (r: any): TaskPreferences => ({
  emailAssign: r.email_assign,
  emailMention: r.email_mention,
  emailComment: r.email_comment,
  emailStatus: r.email_status,
  emailDue: r.email_due,
  digest: r.digest,
  digestHour: Number(r.digest_hour),
  dashboard: (r.dashboard ?? {}) as DashboardConfig,
  board: (r.board ?? {}) as BoardConfig,
})

const COLS = 'email_assign, email_mention, email_comment, email_status, email_due, digest, digest_hour, dashboard, board'

export async function getPreferences(adminId: string): Promise<TaskPreferences> {
  const r = await one(pool, `SELECT ${COLS} FROM task_preferences WHERE admin_id = $1`, [adminId])
  return r ? toPrefs(r) : { ...DEFAULT_PREFERENCES }
}

const COLUMN: Record<Exclude<keyof TaskPreferences, 'dashboard' | 'board'>, string> = {
  emailAssign: 'email_assign',
  emailMention: 'email_mention',
  emailComment: 'email_comment',
  emailStatus: 'email_status',
  emailDue: 'email_due',
  digest: 'digest',
  digestHour: 'digest_hour',
}

/** Saves the given settings; dashboard and board replace the stored object. */
export async function updatePreferences(adminId: string, patch: Partial<TaskPreferences>): Promise<TaskPreferences> {
  const cols: string[] = []
  const params: unknown[] = [adminId]
  for (const [key, col] of Object.entries(COLUMN) as [keyof typeof COLUMN, string][]) {
    if (patch[key] === undefined) continue
    params.push(patch[key])
    cols.push(col)
  }
  if (patch.dashboard !== undefined) {
    params.push(JSON.stringify(patch.dashboard))
    cols.push('dashboard')
  }
  if (patch.board !== undefined) {
    params.push(JSON.stringify(patch.board))
    cols.push('board')
  }
  if (!cols.length) return getPreferences(adminId)
  const values = cols.map((c, i) => (c === 'dashboard' || c === 'board' ? `$${i + 2}::jsonb` : `$${i + 2}`))
  const r = await one(
    pool,
    `INSERT INTO task_preferences (admin_id, ${cols.join(', ')}) VALUES ($1, ${values.join(', ')})
     ON CONFLICT (admin_id) DO UPDATE SET ${cols.map(c => `${c} = EXCLUDED.${c}`).join(', ')}, updated_at = now()
     RETURNING ${COLS}`,
    params
  )
  return toPrefs(r)
}
