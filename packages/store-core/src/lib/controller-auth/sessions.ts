import crypto from 'crypto'
import { query, queryMany, queryOne } from '@/lib/shared/db'
import { evaluateBinding, hashToken, ipNetwork, langPrimary, normPlatform, type SessionSignals } from '@/lib/auth/auth-sessions'
import { customScopesOf, isControllerRole, normalizeScopes, type ControllerRole, type ControllerScope } from '@/lib/controller-auth/roles'

// Controller sessions (controller_sessions). The controller_sid cookie carries a random token; the row keeps only its
// SHA-256. Same device binding as admin sessions (a replay from a clearly different browser revokes the session).
// Only an active member's session resolves: suspending or removing a member ends their sessions at once.

export const CONTROLLER_SESSION_TTL_S = 12 * 60 * 60
export const CONTROLLER_IDLE_MS = 60 * 60_000
export const CONTROLLER_STEP_UP_MINUTES = 15
const TOUCH_MS = 5 * 60_000
const TOKEN_RE = /^[0-9a-f]{64}$/i
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface ControllerSession {
  sid: string
  sessionId: string
  userId: string
  email: string
  name: string | null
  role: ControllerRole
  /** The member's own scope set, read live with the session; null = their role's preset. */
  scopes: ControllerScope[] | null
  /** Their role's edited preset, read live with the session; null = the built-in one. */
  preset: ControllerScope[] | null
  methods: string[]
  stepUpAt: string | null
  certCN: string | null
  /** Normalised serial of the certificate the session signed in with; null for sessions from before it was recorded. */
  certSerial: string | null
  createdAt: string
  expiresAt: string
  deadlineAt: string
}

export interface ControllerSessionRow {
  id: string
  created_at: string
  last_seen_at: string
  expires_at: string
  user_agent: string | null
  ip_address: string | null
  methods: string[]
}

export async function createControllerSession(a: {
  userId: string
  methods: string[]
  certCN?: string | null
  certSerial?: string | null
  signals?: SessionSignals | null
  stepUpMethod?: string | null
}): Promise<{ sid: string; id: string; expiresAt: string }> {
  const token = crypto.randomBytes(32).toString('hex')
  const expiresAt = new Date(Date.now() + CONTROLLER_SESSION_TTL_S * 1000).toISOString()
  const s = a.signals || {}
  const row = await queryOne<{ id: string }>(
    `INSERT INTO controller_sessions (user_id, token_hash, methods, step_up_at, step_up_method, cert_cn, cert_serial, user_agent, ip_address, accept_lang, ua_platform, ip_net, expires_at)
     VALUES ($1, $2, $3::jsonb, CASE WHEN $4::text IS NULL THEN NULL ELSE now() END, $4, $5, $12, $6, $7, $8, $9, $10, $11)
     RETURNING id::text`,
    [
      a.userId,
      hashToken(token),
      JSON.stringify(a.methods),
      a.stepUpMethod ?? null,
      a.certCN || null,
      s.userAgent || null,
      s.ip ? String(s.ip).split(',')[0].trim() : null,
      langPrimary(s.acceptLanguage),
      normPlatform(s.uaPlatform),
      ipNetwork(s.ip),
      expiresAt,
      a.certSerial || null,
    ]
  )
  if (!row) throw new Error('Failed to create controller session')
  await query(`UPDATE controller_users SET last_sign_in_at = now(), updated_at = now() WHERE id = $1`, [a.userId])
  return { sid: token, id: row.id, expiresAt }
}

type Row = {
  id: string
  user_id: string
  methods: unknown
  step_up_at: string | null
  cert_cn: string | null
  cert_serial: string | null
  user_agent: string | null
  accept_lang: string | null
  ua_platform: string | null
  ip_net: string | null
  created_at: string
  last_seen_at: string
  expires_at: string
  revoked_at: string | null
  email: string
  name: string | null
  role: string
  scopes: unknown
  role_scopes: unknown
  status: string
  access_expires_at: string | null
}

/** The live session behind a controller_sid token, or null (bad shape, unknown, revoked, expired, idle, replayed, or the
 *  member is no longer active). `signals` = the request's binding signals; omit to skip the replay check. */
export async function resolveControllerSession(sid: string | null | undefined, signals?: SessionSignals | null, opts?: { touch?: boolean }): Promise<ControllerSession | null> {
  if (!sid || !TOKEN_RE.test(sid)) return null
  let row: Row | null
  try {
    row = await queryOne<Row>(
      `SELECT s.id::text, s.user_id::text, s.methods, s.step_up_at, s.cert_cn, s.cert_serial, s.user_agent, s.accept_lang, s.ua_platform, s.ip_net,
              s.created_at, s.last_seen_at, s.expires_at, s.revoked_at, u.email, u.name, u.role, u.scopes, rp.scopes AS role_scopes, u.status, u.access_expires_at
         FROM controller_sessions s JOIN controller_users u ON u.id = s.user_id LEFT JOIN controller_role_scopes rp ON rp.role = u.role
        WHERE s.token_hash = $1`,
      [hashToken(sid)]
    )
  } catch {
    return null
  }
  if (!row || row.revoked_at) return null
  const now = Date.now()
  if (new Date(row.expires_at).getTime() <= now) return null
  let lastSeen = new Date(row.last_seen_at).getTime()
  if (now - lastSeen > CONTROLLER_IDLE_MS) return null
  if (row.status !== 'active' || !isControllerRole(row.role)) return null
  if (row.access_expires_at && new Date(row.access_expires_at).getTime() <= now) return null
  if (signals) {
    const d = evaluateBinding({ userAgent: row.user_agent, acceptLang: row.accept_lang, uaPlatform: row.ua_platform, ipNet: row.ip_net, fpHash: null }, signals)
    if (d.revoke) {
      void Promise.resolve(query(`UPDATE controller_sessions SET revoked_at = now(), revoke_reason = 'binding' WHERE id = $1 AND revoked_at IS NULL`, [row.id])).catch(() => {})
      return null
    }
  }
  if (opts?.touch !== false && now - lastSeen > TOUCH_MS) {
    void Promise.resolve(query(`UPDATE controller_sessions SET last_seen_at = now() WHERE id = $1`, [row.id])).catch(() => {})
    lastSeen = now
  }
  return {
    sid,
    sessionId: row.id,
    userId: row.user_id,
    email: row.email,
    name: row.name,
    role: row.role,
    scopes: customScopesOf(row.role, row.scopes),
    preset: normalizeScopes(row.role_scopes),
    methods: Array.isArray(row.methods) ? (row.methods as string[]) : [],
    stepUpAt: row.step_up_at ? new Date(row.step_up_at).toISOString() : null,
    certCN: row.cert_cn,
    certSerial: row.cert_serial,
    createdAt: new Date(row.created_at).toISOString(),
    expiresAt: new Date(row.expires_at).toISOString(),
    deadlineAt: new Date(Math.min(new Date(row.expires_at).getTime(), lastSeen + CONTROLLER_IDLE_MS)).toISOString(),
  }
}

export function controllerStepUpFresh(s: Pick<ControllerSession, 'stepUpAt'> | null, minutes = CONTROLLER_STEP_UP_MINUTES, now = Date.now()): boolean {
  return !!s?.stepUpAt && now - new Date(s.stepUpAt).getTime() < minutes * 60_000
}

export async function markControllerStepUp(sessionId: string, method: string): Promise<void> {
  await query(`UPDATE controller_sessions SET step_up_at = now(), step_up_method = $2 WHERE id = $1 AND revoked_at IS NULL`, [sessionId, method])
}

/** Logout: the session behind this cookie only. */
export async function revokeControllerSession(sid: string | null | undefined, reason = 'logout'): Promise<void> {
  if (!sid || !TOKEN_RE.test(sid)) return
  await query(`UPDATE controller_sessions SET revoked_at = now(), revoke_reason = $2 WHERE token_hash = $1 AND revoked_at IS NULL`, [hashToken(sid), reason])
}

/** One of the member's own sessions, by row id (My profile). */
export async function revokeControllerSessionById(userId: string, id: string, reason = 'signed_out'): Promise<boolean> {
  if (!UUID_RE.test(id)) return false
  const r = await queryOne<{ id: string }>(
    `UPDATE controller_sessions SET revoked_at = now(), revoke_reason = $3 WHERE id = $2 AND user_id = $1 AND revoked_at IS NULL RETURNING id::text`,
    [userId, id, reason]
  )
  return !!r
}

/** Every live session of a member (offboarding, suspension, "sign out everywhere"), optionally keeping one. */
export async function revokeAllControllerSessions(userId: string, reason: string, exceptSessionId?: string | null): Promise<number> {
  const res = await query<{ id: string }>(
    `UPDATE controller_sessions SET revoked_at = now(), revoke_reason = $2
      WHERE user_id = $1 AND revoked_at IS NULL AND ($3::uuid IS NULL OR id <> $3::uuid) RETURNING id`,
    [userId, reason, exceptSessionId ?? null]
  )
  return res?.rowCount || 0
}

export async function listControllerSessions(userId: string): Promise<ControllerSessionRow[]> {
  const rows = await queryMany<ControllerSessionRow & { methods: unknown }>(
    `SELECT id::text, created_at, last_seen_at, expires_at, user_agent, ip_address, methods
       FROM controller_sessions
      WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now() AND last_seen_at > now() - make_interval(mins => $2)
      ORDER BY last_seen_at DESC`,
    [userId, CONTROLLER_IDLE_MS / 60_000]
  )
  return (rows || []).map(r => ({ ...r, methods: Array.isArray(r.methods) ? (r.methods as string[]) : [] }))
}
