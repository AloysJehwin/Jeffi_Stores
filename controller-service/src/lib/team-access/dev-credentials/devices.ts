import crypto from 'crypto'
import { query, queryMany, queryOne } from '@/lib/shared/db'
import redis from '@/lib/shared/redis'
import { hashToken, ipNetwork } from '@/lib/auth/auth-sessions'
import { controllerAudit } from '@/lib/controller-auth/audit'
import { sendDevDeviceNotice } from '@/lib/controller-auth/emails'
import { customScopesOf, hasControllerScope, isControllerRole, normalizeScopes, type ControllerRole, type ControllerScope } from '@/lib/controller-auth/roles'
import type { ControllerSession } from '@/lib/controller-auth/sessions'
import { TeamError, type Actor } from '../errors'
import { namesFor } from './catalog'

// Signing a developer's terminal in (a device-code flow) and the tokens it holds. A token works only with the Ed25519
// key the terminal made at sign-in: every call is signed, so a copied token alone is useless.

const LOGIN_TTL_S = 600
export const POLL_INTERVAL_S = 5
export const TOKEN_TTL_S = 12 * 3600
export const TOKEN_MAX_S = 7 * 86400
const SKEW_MS = 120_000
const MAX_PENDING = 200
const MISS_MAX = 10
const MISS_WINDOW_S = 900
const BUNDLES_PER_HOUR = 60
// No vowels, 0/O or 1/I: easy to read out, hard to spell a word.
const CODE_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ23456789'
const TOKEN_RE = /^Bearer (jdev_[0-9a-f]{64})$/

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max) : '')
const iso = (v: string | Date) => new Date(v).toISOString()

function publicKeyOf(b64: unknown): crypto.KeyObject {
  try {
    const key = crypto.createPublicKey({ key: Buffer.from(String(b64), 'base64'), format: 'der', type: 'spki' })
    if (key.asymmetricKeyType === 'ed25519') return key
  } catch {}
  throw new TeamError(400, 'Send an Ed25519 public key.')
}

export interface Signed {
  method: string
  path: string
  body: string
  timestamp: string | null
  signature: string | null
}

/** What the terminal signs; infra/scripts/team-env.mjs builds the same string. */
export const signingString = (r: Pick<Signed, 'method' | 'path' | 'body' | 'timestamp'>) =>
  `${r.method.toUpperCase()}\n${r.path}\n${r.timestamp}\n${crypto.createHash('sha256').update(r.body).digest('hex')}`

export function verifySigned(publicKey: string, r: Signed, now = Date.now()): boolean {
  const ts = Number(r.timestamp)
  if (!r.signature || !r.timestamp || !Number.isFinite(ts) || Math.abs(now - ts) > SKEW_MS) return false
  try {
    return crypto.verify(null, Buffer.from(signingString(r)), publicKeyOf(publicKey), Buffer.from(r.signature, 'base64'))
  } catch {
    return false
  }
}

const newUserCode = () => {
  const c = Array.from({ length: 8 }, () => CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)]).join('')
  return `${c.slice(0, 4)}-${c.slice(4)}`
}

export function normalizeUserCode(raw: unknown): string | null {
  const c = String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  return c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : null
}

export async function startLogin(input: { publicKey: unknown; machine: unknown; os: unknown; ip: string | null }) {
  publicKeyOf(input.publicKey)
  const machine = clean(input.machine, 100)
  if (!machine) throw new TeamError(400, 'Name the machine.')
  await query(`DELETE FROM team_dev_logins WHERE expires_at < now()`)
  const pending = await queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM team_dev_logins WHERE status = 'pending'`)
  if (Number(pending?.n) >= MAX_PENDING) throw new TeamError(429, 'Too many sign-ins are waiting. Try again in a few minutes.')
  const deviceCode = crypto.randomBytes(32).toString('hex')
  const userCode = newUserCode()
  await query(
    `INSERT INTO team_dev_logins (device_code_hash, user_code, public_key, machine, os, ip_address, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, now() + make_interval(secs => $7))`,
    [hashToken(deviceCode), userCode, String(input.publicKey), machine, clean(input.os, 100) || null, input.ip, LOGIN_TTL_S]
  )
  return { device_code: deviceCode, user_code: userCode, expires_in: LOGIN_TTL_S, interval: POLL_INTERVAL_S }
}

interface LoginRow {
  id: string
  user_code: string
  public_key: string
  machine: string
  os: string | null
  ip_address: string | null
  status: 'pending' | 'approved' | 'denied' | 'used'
  created_at: string
  expires_at: string
}
const LOGIN_COLS = 'id::text, user_code, public_key, machine, os, ip_address, status, created_at, expires_at'

const missKey = (userId: string) => `ctl:devcode:${userId}`

/** The waiting sign-in a member typed the code of; wrong codes are counted. */
async function pendingLogin(userId: string, rawCode: unknown): Promise<LoginRow> {
  const misses = Number(await redis.get(missKey(userId)).catch(() => 0)) || 0
  if (misses >= MISS_MAX) throw new TeamError(429, 'Too many wrong codes. Wait 15 minutes.')
  const code = normalizeUserCode(rawCode)
  const row = code ? await queryOne<LoginRow>(`SELECT ${LOGIN_COLS} FROM team_dev_logins WHERE user_code = $1 AND status = 'pending' AND expires_at > now()`, [code]) : null
  if (row) return row
  await Promise.resolve(redis.set(missKey(userId), String(misses + 1), 'EX', MISS_WINDOW_S)).catch(() => {})
  throw new TeamError(404, 'No sign-in is waiting with that code. A code lasts 10 minutes.')
}

const otherNetwork = (a: string | null, b: string | null) => {
  const x = ipNetwork(a)
  const y = ipNetwork(b)
  return !!x && !!y && x !== y
}

/** What the approve page shows: the machine asking, and the names it would get. */
export async function approvalView(s: ControllerSession, code: unknown, ip: string | null) {
  const row = await pendingLogin(s.userId, code)
  return {
    code: row.user_code,
    machine: row.machine,
    os: row.os,
    ip: row.ip_address,
    differentNetwork: otherNetwork(row.ip_address, ip),
    createdAt: iso(row.created_at),
    expiresAt: iso(row.expires_at),
    sets: await namesFor(s),
  }
}

export async function decideLogin(
  s: ControllerSession,
  input: { code?: unknown; approve?: unknown; confirmNetwork?: unknown },
  ip: string | null,
  req?: Pick<Request, 'headers'> | null
) {
  const approve = input.approve === true
  const row = await pendingLogin(s.userId, input.code)
  if (approve) {
    if (!hasControllerScope(s, 'devcreds:read')) throw new TeamError(403, 'Your controller role receives no dev credentials.')
    if (otherNetwork(row.ip_address, ip) && input.confirmNetwork !== true) throw new TeamError(409, 'That terminal is on another network than this browser. Confirm it is yours.')
  }
  const done = await queryOne<{ id: string }>(
    `UPDATE team_dev_logins SET status = $2, approved_by = $3 WHERE id = $1 AND status = 'pending' AND expires_at > now() RETURNING id::text`,
    [row.id, approve ? 'approved' : 'denied', approve ? s.userId : null]
  )
  if (!done) throw new TeamError(409, 'That sign-in was already answered or has expired.')
  await controllerAudit({
    actorId: s.userId,
    actorEmail: s.email,
    action: approve ? 'dev_device_approved' : 'dev_device_denied',
    entityType: 'dev_device',
    entityId: row.id,
    summary: `${approve ? 'Signed in' : 'Refused'} a terminal on ${row.machine} for dev credentials`,
    metadata: { machine: row.machine, os: row.os, terminalIp: row.ip_address },
    request: req,
  })
  if (approve) {
    await sendDevDeviceNotice({ email: s.email, name: s.name, machine: row.machine, ip: row.ip_address }).catch((e) =>
      console.error('[dev-credentials] notice not sent', (e as Error)?.message)
    )
  }
  return { approved: approve, machine: row.machine }
}

interface MemberCols {
  email: string
  role: string
  scopes: unknown
  role_scopes: unknown
  status: string
  access_expires_at: string | null
}
export interface DevMember {
  userId: string
  email: string
  role: ControllerRole
  scopes: ControllerScope[] | null
  preset: ControllerScope[] | null
}

function activeMember(userId: string, m: MemberCols | null): DevMember | null {
  if (!m || m.status !== 'active' || !isControllerRole(m.role)) return null
  if (m.access_expires_at && new Date(m.access_expires_at).getTime() <= Date.now()) return null
  return { userId, email: m.email, role: m.role, scopes: customScopesOf(m.role, m.scopes), preset: normalizeScopes(m.role_scopes) }
}

/** The waiting terminal asking whether it was approved; the token is handed out once. */
export async function pollLogin(deviceCode: unknown, signed: Signed) {
  const row =
    typeof deviceCode === 'string' && /^[0-9a-f]{64}$/.test(deviceCode)
      ? await queryOne<LoginRow>(`SELECT ${LOGIN_COLS} FROM team_dev_logins WHERE device_code_hash = $1`, [hashToken(deviceCode)])
      : null
  if (!row || new Date(row.expires_at).getTime() <= Date.now()) return { status: 'expired' as const }
  if (!verifySigned(row.public_key, signed)) throw new TeamError(401, 'Bad signature. Check this machine’s clock.')
  if (row.status === 'pending') return { status: 'pending' as const }
  if (row.status === 'denied') return { status: 'denied' as const }
  const claimed = await queryOne<{ approved_by: string }>(`UPDATE team_dev_logins SET status = 'used' WHERE id = $1 AND status = 'approved' RETURNING approved_by::text`, [row.id])
  if (!claimed) return { status: 'expired' as const }
  const member = activeMember(
    claimed.approved_by,
    await queryOne<MemberCols>(
      `SELECT u.email, u.role, u.scopes, rp.scopes AS role_scopes, u.status, u.access_expires_at
         FROM controller_users u LEFT JOIN controller_role_scopes rp ON rp.role = u.role WHERE u.id = $1`,
      [claimed.approved_by]
    )
  )
  if (!member) return { status: 'denied' as const }
  const token = `jdev_${crypto.randomBytes(32).toString('hex')}`
  const issued = await queryOne<{ expires_at: string; max_expires_at: string }>(
    `INSERT INTO team_dev_tokens (user_id, token_hash, public_key, machine, os, ip_address, expires_at, max_expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, now() + make_interval(secs => $7), now() + make_interval(secs => $8)) RETURNING expires_at, max_expires_at`,
    [member.userId, hashToken(token), row.public_key, row.machine, row.os, row.ip_address, TOKEN_TTL_S, TOKEN_MAX_S]
  )
  return { status: 'approved' as const, token, expires_at: iso(issued!.expires_at), max_expires_at: iso(issued!.max_expires_at), member: { email: member.email, role: member.role } }
}

export interface DevAuth extends DevMember {
  tokenId: string
  machine: string
  expiresAt: string
  maxExpiresAt: string
}

/** The signed-in terminal behind a request, or 401. A member no longer active loses the token here too. */
export async function authenticateDevice(authorization: string | null, signed: Signed): Promise<DevAuth> {
  const refuse = () => new TeamError(401, 'This terminal is not signed in. Run: node infra/scripts/team-env.mjs login')
  const token = authorization?.match(TOKEN_RE)?.[1]
  if (!token) throw refuse()
  const row = await queryOne<MemberCols & { id: string; user_id: string; public_key: string; machine: string; expires_at: string; max_expires_at: string; revoked_at: string | null }>(
    `SELECT t.id::text, t.user_id::text, t.public_key, t.machine, t.expires_at, t.max_expires_at, t.revoked_at,
            u.email, u.role, u.scopes, rp.scopes AS role_scopes, u.status, u.access_expires_at
       FROM team_dev_tokens t JOIN controller_users u ON u.id = t.user_id LEFT JOIN controller_role_scopes rp ON rp.role = u.role
      WHERE t.token_hash = $1`,
    [hashToken(token)]
  )
  if (!row || row.revoked_at || new Date(row.expires_at).getTime() <= Date.now() || !verifySigned(row.public_key, signed)) throw refuse()
  const member = activeMember(row.user_id, row)
  if (!member) {
    await query(`UPDATE team_dev_tokens SET revoked_at = now(), revoked_reason = 'member_inactive' WHERE id = $1 AND revoked_at IS NULL`, [row.id])
    throw refuse()
  }
  await query(`UPDATE team_dev_tokens SET last_used_at = now() WHERE id = $1`, [row.id])
  return { ...member, tokenId: row.id, machine: row.machine, expiresAt: iso(row.expires_at), maxExpiresAt: iso(row.max_expires_at) }
}

export async function countBundle(tokenId: string): Promise<void> {
  const key = `ctl:devbundle:${tokenId}`
  const n = Number(await redis.incr(key).catch(() => 0)) || 0
  if (n === 1) await Promise.resolve(redis.set(key, '1', 'EX', 3600)).catch(() => {})
  if (n > BUNDLES_PER_HOUR) throw new TeamError(429, 'Too many credential fetches from this terminal. Try again later.')
}

export async function renewDevice(auth: DevAuth) {
  const r = await queryOne<{ expires_at: string }>(
    `UPDATE team_dev_tokens SET expires_at = LEAST(now() + make_interval(secs => $2), max_expires_at) WHERE id = $1 AND revoked_at IS NULL RETURNING expires_at`,
    [auth.tokenId, TOKEN_TTL_S]
  )
  if (!r) throw new TeamError(401, 'This terminal is not signed in. Run: node infra/scripts/team-env.mjs login')
  return { expires_at: iso(r.expires_at), max_expires_at: auth.maxExpiresAt }
}

export interface DeviceRow {
  id: string
  userId: string
  email: string
  machine: string
  os: string | null
  ip: string | null
  createdAt: string
  expiresAt: string
  lastUsedAt: string | null
}

/** Terminals still signed in: one member's, or everyone's. */
export async function listDevices(userId?: string): Promise<DeviceRow[]> {
  const rows = await queryMany<{ id: string; user_id: string; email: string; machine: string; os: string | null; ip_address: string | null; created_at: string; expires_at: string; last_used_at: string | null }>(
    `SELECT t.id::text, t.user_id::text, u.email, t.machine, t.os, t.ip_address, t.created_at, t.expires_at, t.last_used_at
       FROM team_dev_tokens t JOIN controller_users u ON u.id = t.user_id
      WHERE t.revoked_at IS NULL AND t.expires_at > now() ${userId ? 'AND t.user_id = $1' : ''}
      ORDER BY t.created_at DESC`,
    userId ? [userId] : []
  )
  return rows.map((r) => ({ id: r.id, userId: r.user_id, email: r.email, machine: r.machine, os: r.os, ip: r.ip_address, createdAt: iso(r.created_at), expiresAt: iso(r.expires_at), lastUsedAt: r.last_used_at ? iso(r.last_used_at) : null }))
}

/** Signs one terminal out; `ownerId` limits it to that member's own. */
export async function revokeDevice(actor: Pick<Actor, 'userId' | 'email'>, id: string, ownerId: string | null, req?: Pick<Request, 'headers'> | null) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new TeamError(404, 'Terminal not found.')
  const r = await queryOne<{ machine: string; user_id: string }>(
    `UPDATE team_dev_tokens SET revoked_at = now(), revoked_reason = 'revoked' WHERE id = $1 AND revoked_at IS NULL ${ownerId ? 'AND user_id = $2' : ''} RETURNING machine, user_id::text`,
    ownerId ? [id, ownerId] : [id]
  )
  if (!r) throw new TeamError(404, 'Terminal not found.')
  await controllerAudit({
    actorId: actor.userId,
    actorEmail: actor.email,
    action: 'dev_device_revoked',
    entityType: 'dev_device',
    entityId: id,
    summary: `Signed out the terminal on ${r.machine}`,
    metadata: { machine: r.machine, member: r.user_id },
    request: req,
  })
  return { revoked: true }
}
