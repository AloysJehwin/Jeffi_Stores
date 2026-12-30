import { createHash, randomInt, timingSafeEqual } from 'node:crypto'
import type { NextRequest } from 'next/server'
import redis from '@/lib/shared/redis'
import { query, queryOne } from '@/lib/shared/db'
import { logAdminAudit, type AuditAction } from '@/lib/shared/admin-audit'
import type { AuditI18n } from '@/lib/admin/audit-summary'
import { controlPlanePool } from '@/lib/tenant-registry/shared'
import { getCurrentTenant } from '@/lib/tenancy/tenant-context'
import {
  DEFAULT_ADMIN_POLICY,
  effectivePolicy,
  normalizePolicy,
  normalizePreferences,
  type AuthPolicy,
  type FactorState,
  type SecondFactor,
  type Surface,
} from '@/lib/auth/factors'

// Server side (no 'server-only': the controller gate in middleware reads policy and state). The factor model: what an admin has set up, the platform policy, second-factor codes by text or
// email, the per-admin lockout and the audit trail. Rules live in factors.ts.

export interface AdminFactorState extends FactorState {
  email: string | null
  firstName: string | null
  mobile: string | null
  totpEnrolledAt: string | null
}

type StateRow = {
  mfa_enabled: boolean
  mfa_enrolled_at: string | null
  mobile: string | null
  mobile_verified_at: string | null
  email: string | null
  first_name: string | null
  passkeys?: number | string
  recovery?: number | string
  preferred?: unknown
}

function toState(r: StateRow | null): AdminFactorState {
  return {
    passkeys: Number(r?.passkeys) || 0,
    totp: !!r?.mfa_enabled,
    phone: !!(r?.mobile && r?.mobile_verified_at),
    recoveryRemaining: Number(r?.recovery) || 0,
    preferred: normalizePreferences(r?.preferred),
    email: r?.email ?? null,
    firstName: r?.first_name ?? null,
    mobile: r?.mobile_verified_at ? (r?.mobile ?? null) : null,
    totpEnrolledAt: r?.mfa_enrolled_at ?? null,
  }
}

const undefinedTable = (err: unknown) => (err as { code?: string })?.code === '42P01'

export async function loadFactorState(adminId: string): Promise<AdminFactorState> {
  try {
    return toState(
      await queryOne<StateRow>(
        `SELECT a.mfa_enabled, a.mfa_enrolled_at, a.mobile, a.mobile_verified_at, u.email, u.first_name,
                (SELECT count(*)::int FROM admin_passkeys p WHERE p.admin_id = a.id) AS passkeys,
                (SELECT count(*)::int FROM admin_mfa_recovery_codes r WHERE r.admin_id = a.id AND r.used_at IS NULL) AS recovery,
                (SELECT m.methods FROM admin_mfa_preferences m WHERE m.admin_id = a.id) AS preferred
           FROM admins a LEFT JOIN users u ON u.id = a.user_id
          WHERE a.id = $1`,
        [adminId]
      )
    )
  } catch (err) {
    // A database the new tables have not reached yet keeps today's TOTP sign-in working.
    if (!undefinedTable(err)) throw err
    return toState(
      await queryOne<StateRow>(
        `SELECT a.mfa_enabled, a.mfa_enrolled_at, a.mobile, a.mobile_verified_at, u.email, u.first_name,
                (SELECT count(*)::int FROM admin_mfa_recovery_codes r WHERE r.admin_id = a.id AND r.used_at IS NULL) AS recovery
           FROM admins a LEFT JOIN users u ON u.id = a.user_id
          WHERE a.id = $1`,
        [adminId]
      )
    )
  }
}

export async function savePreferences(adminId: string, methods: SecondFactor[]): Promise<void> {
  await query(
    `INSERT INTO admin_mfa_preferences (admin_id, methods, updated_at) VALUES ($1, $2::jsonb, now())
     ON CONFLICT (admin_id) DO UPDATE SET methods = EXCLUDED.methods, updated_at = now()`,
    [adminId, JSON.stringify(normalizePreferences(methods))]
  )
}

// ── Policy: one for the whole platform, set in the controller and kept in the control plane (the flagship DB), so
// every store's admin panel reads the same row. Cached briefly per process. ──

/** The store this request runs for ('platform' = the flagship). */
const storeKey = () => {
  try {
    return getCurrentTenant()?.tenantId ?? 'platform'
  } catch {
    return 'platform'
  }
}

const POLICY_TTL_MS = 30_000
const policyCache = new Map<Surface, { at: number; row: StoredPolicy | null }>()

type PolicyRow = {
  allowed_methods: unknown
  require_passkey_roles: unknown
  min_factors: number
  passkey_two_factor: boolean
  step_up: unknown
  step_up_minutes: number
  updated_at: string | Date | null
}

export interface StoredPolicy {
  policy: AuthPolicy
  updatedAt: string | null
}

/** The stored policy with when it last changed, or null (defaults apply). */
export async function storedAuthPolicyRow(surface: Surface): Promise<StoredPolicy | null> {
  const hit = policyCache.get(surface)
  if (hit && Date.now() - hit.at < POLICY_TTL_MS) return hit.row
  let row: StoredPolicy | null = null
  try {
    const { rows } = await controlPlanePool().query<PolicyRow>(
      `SELECT allowed_methods, require_passkey_roles, min_factors, passkey_two_factor, step_up, step_up_minutes, updated_at
         FROM admin_auth_policy WHERE surface = $1`,
      [surface]
    )
    const r = rows[0]
    row = r
      ? {
          policy: normalizePolicy({
            allowedMethods: r.allowed_methods,
            requirePasskeyRoles: r.require_passkey_roles,
            minFactors: r.min_factors,
            passkeyTwoFactor: r.passkey_two_factor,
            stepUp: r.step_up,
            stepUpMinutes: r.step_up_minutes,
          }),
          updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : null,
        }
      : null
  } catch {
    row = null
  }
  policyCache.set(surface, { at: Date.now(), row })
  return row
}

/** The stored policy only, or null (defaults apply). */
export async function storedAuthPolicy(surface: Surface): Promise<AuthPolicy | null> {
  return (await storedAuthPolicyRow(surface))?.policy ?? null
}

export async function getAuthPolicy(surface: Surface): Promise<AuthPolicy> {
  return effectivePolicy(surface, await storedAuthPolicy(surface))
}

/** Saved from the controller; actorId is the controller member. */
export async function saveAuthPolicy(surface: Surface, raw: unknown, actorId: string): Promise<AuthPolicy> {
  const p = normalizePolicy(raw)
  await controlPlanePool().query(
    `INSERT INTO admin_auth_policy (surface, allowed_methods, require_passkey_roles, min_factors, passkey_two_factor, step_up, step_up_minutes, updated_by, updated_at)
     VALUES ($1, $2::jsonb, $3::jsonb, $4, $5, $6::jsonb, $7, $8, now())
     ON CONFLICT (surface) DO UPDATE SET allowed_methods = EXCLUDED.allowed_methods, require_passkey_roles = EXCLUDED.require_passkey_roles,
       min_factors = EXCLUDED.min_factors, passkey_two_factor = EXCLUDED.passkey_two_factor, step_up = EXCLUDED.step_up,
       step_up_minutes = EXCLUDED.step_up_minutes, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [surface, JSON.stringify(p.allowedMethods), JSON.stringify(p.requirePasskeyRoles), p.minFactors, p.passkeyTwoFactor, JSON.stringify(p.stepUp), p.stepUpMinutes, actorId]
  )
  policyCache.delete(surface)
  return p
}

export { DEFAULT_ADMIN_POLICY }

// ── Lockout: too many wrong second factors locks that admin's second step for a while. ──

const FAIL_MAX = 8
const FAIL_WINDOW_S = 15 * 60
const failKey = (surface: Surface, adminId: string) => `mfa:fail:${surface}:${adminId}`

/** Seconds until the admin may try again; 0 when not locked. */
export async function secondFactorLockedFor(adminId: string, surface: Surface): Promise<number> {
  try {
    const n = Number(await redis.get(failKey(surface, adminId))) || 0
    if (n < FAIL_MAX) return 0
    return Math.max(1, Number(await redis.ttl(failKey(surface, adminId))) || FAIL_WINDOW_S)
  } catch {
    return 0
  }
}

export async function recordSecondFactorFailure(adminId: string, surface: Surface): Promise<void> {
  try {
    const key = failKey(surface, adminId)
    const n = await redis.incr(key)
    if (n === 1 || (await redis.ttl(key)) < 0) await redis.set(key, String(n), 'EX', FAIL_WINDOW_S)
  } catch {
    /* the route rate limit still applies */
  }
}

export async function clearSecondFactorFailures(adminId: string, surface: Surface): Promise<void> {
  await Promise.resolve(redis.del(failKey(surface, adminId))).catch(() => {})
}

/** A sign-in ticket issues at most one session. */
export async function claimTicketOnce(jti: unknown, ttlS = 600): Promise<boolean> {
  if (typeof jti !== 'string' || !jti) return true
  const key = `mfa:used:${jti}`
  if (await redis.get(key)) return false
  // SET NX: of two concurrent replays only one wins (the in-memory dev fallback relies on the GET above).
  return (await redis.set(key, '1', 'EX', ttlS, 'NX')) === 'OK'
}

// ── Second-factor codes by text/WhatsApp or email. A namespace of their own, so an identity code never counts. ──

type CodeMethod = 'phone' | 'email_otp'
const CODE_TTL_S = 600
const CODE_ATTEMPTS = 5
const COOLDOWNS_S = [30, 60, 120, 300, 600]
const hashCode = (c: string) => createHash('sha256').update(c).digest('hex')

export type SendCodeResult =
  | { ok: true; channel: 'whatsapp' | 'sms' | 'email'; to: string; retryAfter: number }
  | { ok: false; error: string; status: number; retryAfter?: number }

export async function sendSecondFactorCode(adminId: string, method: CodeMethod, surface: Surface): Promise<SendCodeResult> {
  const state = await loadFactorState(adminId)
  const sendKey = `mfa:send:${surface}:${method}:${adminId}`
  const now = Math.floor(Date.now() / 1000)
  const raw = await redis.get(sendKey)
  const { n, last } = raw ? (JSON.parse(raw) as { n: number; last: number }) : { n: 0, last: 0 }
  const wait = n ? COOLDOWNS_S[Math.min(n - 1, COOLDOWNS_S.length - 1)] - (now - last) : 0
  if (wait > 0) return { ok: false, error: `Wait ${wait}s before asking for another code.`, status: 429, retryAfter: wait }

  const code = String(randomInt(100000, 1000000))
  let channel: 'whatsapp' | 'sms' | 'email'
  let to: string
  if (method === 'phone') {
    if (!state.mobile) return { ok: false, error: 'Add and verify a mobile number first.', status: 400 }
    const { getFeatureFlags } = await import('@/lib/catalog/site-controls')
    const flags = await getFeatureFlags().catch(() => ({ smsEnabled: true, whatsappEnabled: true }))
    const channels = [flags.whatsappEnabled && 'whatsapp', flags.smsEnabled && 'sms'].filter(Boolean) as Array<'whatsapp' | 'sms'>
    if (!channels.length) return { ok: false, error: 'Text and WhatsApp codes are switched off for this store.', status: 409 }
    const [{ deliverAdminCode, maskMobile }, { currentBrandNameAsync }] = await Promise.all([import('@/lib/auth/admin-mobile'), import('@/lib/catalog/brand')])
    const sent = await deliverAdminCode(storeKey() === 'platform' ? null : storeKey(), state.mobile, code, await currentBrandNameAsync(), channels)
    if (!sent) return { ok: false, error: 'The code could not be sent by WhatsApp or SMS. Try another way.', status: 502 }
    channel = sent
    to = maskMobile(state.mobile) || ''
  } else {
    if (!state.email) return { ok: false, error: 'This account has no email address.', status: 400 }
    const { sendAdminOTPEmail } = await import('@/lib/email')
    await sendAdminOTPEmail(state.email, code, state.firstName || undefined)
    channel = 'email'
    to = maskEmail(state.email)
  }
  await redis.set(`mfa:code:${surface}:${method}:${adminId}`, JSON.stringify({ hash: hashCode(code), attempts: 0 }), 'EX', CODE_TTL_S)
  await redis.set(sendKey, JSON.stringify({ n: n + 1, last: now }), 'EX', 3600)
  return { ok: true, channel, to, retryAfter: COOLDOWNS_S[Math.min(n, COOLDOWNS_S.length - 1)] }
}

export async function checkSecondFactorCode(adminId: string, method: CodeMethod, surface: Surface, code: string): Promise<boolean> {
  const key = `mfa:code:${surface}:${method}:${adminId}`
  const raw = await redis.get(key)
  if (!raw || !/^\d{6}$/.test(String(code).trim())) return false
  const pending = JSON.parse(raw) as { hash: string; attempts: number }
  const ok = timingSafeEqual(Buffer.from(hashCode(String(code).trim())), Buffer.from(pending.hash))
  if (ok) {
    await redis.del(key)
    return true
  }
  if (pending.attempts + 1 >= CODE_ATTEMPTS) await redis.del(key)
  else await redis.set(key, JSON.stringify({ ...pending, attempts: pending.attempts + 1 }), 'EX', Math.max(1, Number(await redis.ttl(key)) || CODE_TTL_S))
  return false
}

export function maskEmail(email: string): string {
  const [user, domain] = email.split('@')
  if (!domain) return email
  return `${user.slice(0, 2)}${'•'.repeat(Math.max(1, Math.min(6, user.length - 2)))}@${domain}`
}

// ── Audit: every enrol, removal, policy change, reset and sign-in. ──

export function auditAuth(e: {
  adminId: string
  actorId?: string | null
  action: AuditAction
  summary: string
  /** The summary as a catalog key (`audit.summary.<key>`) and params: shown in the reader's language. */
  i18n?: AuditI18n
  metadata?: Record<string, unknown>
  request?: NextRequest | Request | null
}): Promise<void> {
  return logAdminAudit({
    adminId: e.actorId ?? e.adminId,
    action: e.action,
    entityType: 'admin',
    entityId: e.adminId,
    summary: e.summary,
    i18n: e.i18n,
    metadata: { kind: 'sign_in_security', ...e.metadata },
    request: (e.request as NextRequest) ?? null,
  }).catch(() => {})
}
