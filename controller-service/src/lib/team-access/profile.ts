import { controllerPasskeys, controllerRelyingParty } from '@/lib/auth/passkeys'
import { generateRecoveryCodes } from '@/lib/auth/mfa'
import { controllerAudit } from '@/lib/controller-auth/audit'
import { CONTROLLER_BRAND } from '@/lib/controller-auth/emails'
import { effectiveScopes, isCustomScopes } from '@/lib/controller-auth/roles'
import { confirmTotp, startTotp } from '@/lib/controller-auth/login'
import { listControllerSessions, type ControllerSession } from '@/lib/controller-auth/sessions'
import { cleanName, getControllerUser, markRecoveryCodesSaved, replaceRecoveryCodes, saveTotp, setGithubLogin, setName } from '@/lib/controller-auth/users'
import { isGithubLogin } from './connectors/github'
import { TeamError } from './errors'
import { reconcileSoon } from './provisioning/reconcile'

// My profile: a controller member's own name, passkeys, authenticator app, recovery codes and sessions. Every change
// is behind the controller step-up (middleware) and audited. Not the admin panel's Account security.

export const audit = (s: Pick<ControllerSession, 'userId' | 'email'>, action: string, summary: string, req: Request, metadata?: Record<string, unknown>) =>
  controllerAudit({ actorId: s.userId, actorEmail: s.email, action, entityType: 'controller_user', entityId: s.userId, summary, metadata: { kind: 'profile', ...metadata }, request: req })

export async function profileOverview(req: Request, s: ControllerSession) {
  const [u, passkeys, sessions] = await Promise.all([getControllerUser(s.userId), controllerPasskeys.list(s.userId), listControllerSessions(s.userId)])
  if (!u) throw new TeamError(404, 'Not found.')
  const rp = controllerRelyingParty(req.headers, CONTROLLER_BRAND)
  return {
    user: {
      id: u.id,
      email: u.email,
      name: u.name,
      github_login: u.github_login,
      role: u.role,
      owner: u.owner,
      onboarded_at: u.onboarded_at,
      last_sign_in_at: u.last_sign_in_at,
      access_expires_at: u.access_expires_at,
      // What they may do (their own set, else the role's) and whether it differs from the role.
      scopes: effectiveScopes(u),
      customScopes: isCustomScopes(u),
    },
    passkeys: passkeys.map(p => ({ id: p.id, name: p.name, created_at: p.created_at, last_used_at: p.last_used_at, backed_up: p.backed_up, usableHere: !!rp && p.rp_id === rp.rpID })),
    totp: { enabled: u.totp, enrolledAt: u.totp_enrolled_at },
    recovery: { remaining: u.recovery_remaining },
    sessions: sessions.map(x => ({ ...x, current: x.id === s.sessionId })),
    passkeysHere: !!rp,
  }
}

export async function renameSelf(req: Request, s: ControllerSession, raw: unknown) {
  const name = cleanName(raw)
  if (!name) throw new TeamError(400, 'Enter your name.')
  await setName(s.userId, name)
  void audit(s, 'profile_updated', 'Changed their name', req)
  return { ok: true, name }
}

export async function setGithubLoginSelf(req: Request, s: ControllerSession, raw: unknown) {
  const v = typeof raw === 'string' ? raw.trim() : ''
  if (v && !isGithubLogin(v)) throw new TeamError(400, 'That isn’t a valid GitHub username.')
  const login = v || null
  await setGithubLogin(s.userId, login)
  void audit(s, 'profile_updated', login ? 'Set their GitHub username' : 'Removed their GitHub username', req)
  // GitHub access follows the username: given to a new one, taken from an old one.
  reconcileSoon(s.userId, 'github_login', null, req)
  return { ok: true, githubLogin: login }
}

export async function addPasskey(req: Request, s: ControllerSession, b: { challengeId?: unknown; response?: unknown; name?: unknown }) {
  const rp = controllerRelyingParty(req.headers, CONTROLLER_BRAND)
  if (!rp) throw new TeamError(400, 'Passkeys are not available on this address.')
  if (!b.response) return controllerPasskeys.registrationOptions({ userId: s.userId, userName: s.email, displayName: s.name || s.email, rp })
  const r = await controllerPasskeys.verifyRegistration({ userId: s.userId, challengeId: b.challengeId, response: b.response, name: b.name, rp })
  if (!r.ok) throw new TeamError(400, r.error)
  void audit(s, 'passkey_added', `Added passkey "${r.name}"`, req, { passkey_id: r.id })
  return { ok: true, id: r.id, name: r.name }
}

export async function renamePasskey(req: Request, s: ControllerSession, id: string, name: unknown) {
  if (!(await controllerPasskeys.rename(s.userId, id, name))) throw new TeamError(404, 'Passkey not found.')
  void audit(s, 'passkey_renamed', 'Renamed a passkey', req, { passkey_id: id })
  return { ok: true }
}

/** A passkey is required on the controller: the last one can't go. */
export async function removePasskey(req: Request, s: ControllerSession, id: string) {
  if ((await controllerPasskeys.count(s.userId)) <= 1) throw new TeamError(409, 'Keep at least one passkey: add another before removing this one.')
  const gone = await controllerPasskeys.remove(s.userId, id)
  if (!gone) throw new TeamError(404, 'Passkey not found.')
  void audit(s, 'passkey_removed', `Removed passkey "${gone.name}"`, req, { passkey_id: id })
  return { ok: true }
}

export async function setUpTotp(req: Request, s: ControllerSession, code: unknown) {
  if (code === undefined) return startTotp(s.userId, s.email)
  if (!(await confirmTotp(s.userId, code))) throw new TeamError(400, 'That code doesn’t match. Check the app and try again.')
  void audit(s, 'totp_added', 'Set up an authenticator app', req)
  return { ok: true }
}

export async function removeTotp(req: Request, s: ControllerSession) {
  await saveTotp(s.userId, null)
  void audit(s, 'totp_removed', 'Removed their authenticator app', req)
  return { ok: true }
}

export async function newRecoveryCodes(req: Request, s: ControllerSession) {
  const codes = await replaceRecoveryCodes(s.userId, generateRecoveryCodes(10))
  await markRecoveryCodesSaved(s.userId)
  void audit(s, 'recovery_codes_replaced', 'Made new recovery codes (the old ones stopped working)', req)
  return { recovery_codes: codes }
}
