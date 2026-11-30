import crypto from 'crypto'
import { query, queryMany, queryOne } from '@/lib/shared/db'
import { controllerOwnerEmails } from '@/lib/auth/controller-access'
import { customScopesOf, normalizeScopes, type ControllerRole, type ControllerScope } from '@/lib/controller-auth/roles'

// Controller members (controller_users): who they are, where their onboarding stands and what they have set up.

export type ControllerStatus = 'invited' | 'onboarding' | 'active' | 'suspended' | 'removed'
export type OnboardingStep = 'verify_email' | 'name' | 'passkey' | 'totp' | 'recovery' | 'terms' | 'done'
export const ONBOARDING_STEPS: Exclude<OnboardingStep, 'done'>[] = ['verify_email', 'name', 'passkey', 'totp', 'recovery', 'terms']

export const INVITE_TTL_DAYS = 7

export interface ControllerUser {
  id: string
  email: string
  name: string | null
  github_login: string | null
  role: ControllerRole
  /** Custom scopes; null = the role's preset. */
  scopes: ControllerScope[] | null
  /** The role's edited preset (controller_role_scopes); null = the built-in one. */
  preset: ControllerScope[] | null
  status: ControllerStatus
  invited_by: string | null
  invited_by_email: string | null
  invited_at: string
  invite_expires_at: string | null
  access_expires_at: string | null
  email_verified_at: string | null
  totp_enrolled_at: string | null
  totp_step_at: string | null
  recovery_codes_at: string | null
  terms_accepted_at: string | null
  onboarded_at: string | null
  last_sign_in_at: string | null
  suspended_at: string | null
  removed_at: string | null
  created_at: string
  passkeys: number
  recovery_remaining: number
  totp: boolean
  /** In CONTROLLER_OWNER_EMAILS: can't be removed, suspended or demoted from the panel. */
  owner: boolean
}

const SELECT = `
  SELECT u.id::text, u.email, u.name, u.github_login, u.role, u.scopes, rp.scopes AS role_scopes, u.status, u.invited_by::text, i.email AS invited_by_email, u.invited_at, u.invite_expires_at,
         u.access_expires_at, u.email_verified_at, u.totp_enrolled_at, u.totp_step_at, u.recovery_codes_at, u.terms_accepted_at,
         u.onboarded_at, u.last_sign_in_at, u.suspended_at, u.removed_at, u.created_at, (u.totp_secret_enc IS NOT NULL) AS totp,
         (SELECT count(*)::int FROM controller_passkeys p WHERE p.user_id = u.id) AS passkeys,
         (SELECT count(*)::int FROM controller_recovery_codes c WHERE c.user_id = u.id AND c.used_at IS NULL) AS recovery_remaining
    FROM controller_users u LEFT JOIN controller_users i ON i.id = u.invited_by LEFT JOIN controller_role_scopes rp ON rp.role = u.role`

type Raw = Omit<ControllerUser, 'owner' | 'passkeys' | 'recovery_remaining' | 'scopes' | 'preset'> & {
  scopes: unknown
  role_scopes?: unknown
  passkeys: number | string; recovery_remaining: number | string }

const normEmail = (e: string) => e.trim().toLowerCase()
export const isOwnerEmail = (email: string | null | undefined) => !!email && controllerOwnerEmails().includes(normEmail(email))

function shape(r: Raw | null): ControllerUser | null {
  if (!r) return null
  const { role_scopes, ...rest } = r
  return { ...rest, scopes: customScopesOf(r.role, r.scopes), preset: normalizeScopes(role_scopes), passkeys: Number(r.passkeys) || 0, recovery_remaining: Number(r.recovery_remaining) || 0, totp: !!r.totp, owner: isOwnerEmail(r.email) }
}

export async function getControllerUser(id: string): Promise<ControllerUser | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  return shape(await queryOne<Raw>(`${SELECT} WHERE u.id = $1`, [id]))
}

export async function getControllerUserByEmail(email: string): Promise<ControllerUser | null> {
  return shape(await queryOne<Raw>(`${SELECT} WHERE u.email = $1`, [normEmail(email)]))
}

export async function listControllerUsers(): Promise<ControllerUser[]> {
  const rows = await queryMany<Raw>(`${SELECT} ORDER BY (u.status = 'removed'), u.created_at`)
  return (rows || []).map(r => shape(r)!)
}

/** A bootstrap owner with no controller user yet gets one: an administrator, invited by nobody, invite never expiring.
 *  Anyone else must already have a row. */
export async function ensureBootstrapUser(email: string): Promise<ControllerUser | null> {
  const e = normEmail(email)
  const found = await getControllerUserByEmail(e)
  if (found || !isOwnerEmail(e)) return found
  await query(
    `INSERT INTO controller_users (email, role, status, invited_by, invite_expires_at) VALUES ($1, 'administrator', 'invited', NULL, NULL)
     ON CONFLICT (email) DO NOTHING`,
    [e]
  )
  return getControllerUserByEmail(e)
}

/** Why this member can't sign in or onboard now, or null. */
export function signInRefusal(u: ControllerUser | null, now = Date.now()): string | null {
  if (!u) return 'This account cannot use the controller.'
  if (u.status === 'suspended') return 'This account is suspended. Ask an administrator.'
  if (u.status === 'removed') return 'This account cannot use the controller.'
  if (u.access_expires_at && new Date(u.access_expires_at).getTime() <= now) return 'Your controller access has expired. Ask an administrator.'
  if (u.status !== 'active' && !u.owner && u.invite_expires_at && new Date(u.invite_expires_at).getTime() <= now) {
    return 'This invitation has expired. Ask an administrator to send a new one.'
  }
  return null
}

/** The first onboarding step not done yet. */
export function onboardingStep(u: Pick<ControllerUser, 'email_verified_at' | 'name' | 'passkeys' | 'totp_step_at' | 'recovery_codes_at' | 'terms_accepted_at'>): OnboardingStep {
  if (!u.email_verified_at) return 'verify_email'
  if (!u.name) return 'name'
  if (u.passkeys < 1) return 'passkey'
  if (!u.totp_step_at) return 'totp'
  if (!u.recovery_codes_at) return 'recovery'
  if (!u.terms_accepted_at) return 'terms'
  return 'done'
}

export function cleanName(raw: unknown): string | null {
  const s = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim().slice(0, 120) : ''
  return s.length >= 1 ? s : null
}

export const hashInviteToken = (t: string) => crypto.createHash('sha256').update(t).digest('hex')

export function newInviteToken(): { token: string; hash: string; expiresAt: string } {
  const token = crypto.randomBytes(24).toString('base64url')
  return { token, hash: hashInviteToken(token), expiresAt: new Date(Date.now() + INVITE_TTL_DAYS * 86_400_000).toISOString() }
}

export async function getControllerUserByInvite(token: unknown): Promise<ControllerUser | null> {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null
  const row = await queryOne<{ id: string }>(`SELECT id::text FROM controller_users WHERE invite_token_hash = $1`, [hashInviteToken(token)])
  return row ? getControllerUser(row.id) : null
}

export async function markEmailVerified(userId: string): Promise<void> {
  await query(
    `UPDATE controller_users SET email_verified_at = COALESCE(email_verified_at, now()),
            status = CASE WHEN status = 'invited' THEN 'onboarding' ELSE status END, updated_at = now() WHERE id = $1`,
    [userId]
  )
}

export async function setName(userId: string, name: string): Promise<void> {
  await query(`UPDATE controller_users SET name = $2, updated_at = now() WHERE id = $1`, [userId, name])
}

export async function setGithubLogin(userId: string, login: string | null): Promise<void> {
  await query(`UPDATE controller_users SET github_login = $2, updated_at = now() WHERE id = $1`, [userId, login])
}

export async function getTotpSecretEnc(userId: string): Promise<string | null> {
  return (await queryOne<{ totp_secret_enc: string | null }>(`SELECT totp_secret_enc FROM controller_users WHERE id = $1`, [userId]))?.totp_secret_enc ?? null
}

export async function saveTotp(userId: string, secretEnc: string | null): Promise<void> {
  await query(
    `UPDATE controller_users SET totp_secret_enc = $2, totp_enrolled_at = CASE WHEN $2::text IS NULL THEN NULL ELSE now() END,
            totp_step_at = COALESCE(totp_step_at, now()), updated_at = now() WHERE id = $1`,
    [userId, secretEnc]
  )
}

export async function skipTotpStep(userId: string): Promise<void> {
  await query(`UPDATE controller_users SET totp_step_at = COALESCE(totp_step_at, now()), updated_at = now() WHERE id = $1`, [userId])
}

/** New recovery codes (the old ones stop working). Returns the plain codes, shown once. */
export async function replaceRecoveryCodes(userId: string, codes: { plain: string; hash: string }[]): Promise<string[]> {
  await query(`DELETE FROM controller_recovery_codes WHERE user_id = $1`, [userId])
  for (const c of codes) await query(`INSERT INTO controller_recovery_codes (user_id, code_hash) VALUES ($1, $2)`, [userId, c.hash])
  return codes.map(c => c.plain)
}

/** The member confirmed they saved their codes (onboarding), or replaced them from My profile. */
export async function markRecoveryCodesSaved(userId: string): Promise<void> {
  await query(`UPDATE controller_users SET recovery_codes_at = now(), updated_at = now() WHERE id = $1`, [userId])
}

export async function consumeRecoveryCode(userId: string, hash: string): Promise<boolean> {
  const r = await queryOne<{ id: string }>(
    `UPDATE controller_recovery_codes SET used_at = now()
      WHERE id = (SELECT id FROM controller_recovery_codes WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL LIMIT 1) AND used_at IS NULL
      RETURNING id::text`,
    [userId, hash]
  )
  return !!r
}

/** Terms accepted: the last step. The member becomes active and the invite token stops working. */
export async function completeOnboarding(userId: string): Promise<void> {
  await query(
    `UPDATE controller_users SET terms_accepted_at = COALESCE(terms_accepted_at, now()), onboarded_at = COALESCE(onboarded_at, now()),
            status = 'active', invite_token_hash = NULL, updated_at = now()
      WHERE id = $1 AND status IN ('invited', 'onboarding')`,
    [userId]
  )
}
