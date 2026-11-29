import { query, queryOne } from '@/lib/shared/db'
import type { Surface } from '@/lib/auth/factors'

// How an admin session signed in. Off the session hot path: only the controller gate, step-ups and Account
// security read it. A session with no row is an admin-panel session from before this table existed.

export interface SessionAuth {
  surface: Surface
  methods: string[]
  step_up_at: string | null
  step_up_method: string | null
  created_at: string
}

export async function recordSessionAuth(sessionId: string, a: { adminId: string; surface: Surface; methods: string[]; stepUpMethod?: string | null }): Promise<void> {
  await query(
    `INSERT INTO admin_session_auth (session_id, admin_id, surface, methods, step_up_at, step_up_method)
     VALUES ($1, $2, $3, $4::jsonb, CASE WHEN $5::text IS NULL THEN NULL ELSE now() END, $5)
     ON CONFLICT (session_id) DO NOTHING`,
    [sessionId, a.adminId, a.surface, JSON.stringify(a.methods), a.stepUpMethod ?? null]
  )
}

/** The table has not reached this DB yet (a store mid-rollout): step-ups can't be recorded, so they aren't asked. */
export async function sessionAuthAvailable(): Promise<boolean> {
  try {
    await queryOne(`SELECT 1 FROM admin_session_auth LIMIT 1`)
    return true
  } catch (err) {
    return (err as { code?: string })?.code !== '42P01'
  }
}

export async function sessionAuth(sessionId: string | null | undefined): Promise<SessionAuth | null> {
  if (!sessionId) return null
  try {
    const r = await queryOne<SessionAuth>(
      `SELECT surface, methods, step_up_at, step_up_method, created_at FROM admin_session_auth WHERE session_id = $1`,
      [sessionId]
    )
    return r && typeof r === 'object' && 'surface' in r ? { ...r, methods: Array.isArray(r.methods) ? r.methods : [] } : null
  } catch {
    return null
  }
}

/** The controller host accepts only sessions its own sign-in issued. Fails closed. */
export async function isControllerSession(sessionId: string | null | undefined): Promise<boolean> {
  return (await sessionAuth(sessionId))?.surface === 'controller'
}

export async function markStepUp(sessionId: string, adminId: string, method: string): Promise<void> {
  await query(
    `INSERT INTO admin_session_auth (session_id, admin_id, surface, methods, step_up_at, step_up_method)
     VALUES ($1, $2, 'admin', '[]'::jsonb, now(), $3)
     ON CONFLICT (session_id) DO UPDATE SET step_up_at = now(), step_up_method = EXCLUDED.step_up_method`,
    [sessionId, adminId, method]
  )
}

export function stepUpFresh(s: SessionAuth | null, minutes: number, now = Date.now()): boolean {
  if (!s?.step_up_at) return false
  return now - new Date(s.step_up_at).getTime() < minutes * 60_000
}
