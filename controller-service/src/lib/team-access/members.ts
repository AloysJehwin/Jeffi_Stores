import { query, queryMany, queryOne } from '@/lib/shared/db'
import { controllerAudit } from '@/lib/controller-auth/audit'
import { sendControllerInvite, sendGithubLoginNotice } from '@/lib/controller-auth/emails'
import {
  assignableRoles,
  canManage,
  effectiveScopes,
  hasControllerScope,
  isControllerRole,
  normalizeScopes,
  presetScopes,
  roleScopes,
  ROLE_LABELS,
  sameScopes,
  scopeLabel,
  ungrantableScopes,
  withLockedScopes,
  type ControllerRole,
  type ControllerScope,
} from '@/lib/controller-auth/roles'
import { revokeAllControllerSessions } from '@/lib/controller-auth/sessions'
import { cleanName, getControllerUser, getControllerUserByEmail, isOwnerEmail, newInviteToken, type ControllerUser } from '@/lib/controller-auth/users'
import { revokeMemberDevices } from './dev-credentials/revoke'
import { checkGithubLogin, saveGithubLogin } from './github-login'
import { revokeAllGrantsFor } from './grants'
import { hasLiveCertificate, issueMemberCertificate, revokeMemberCertificates } from './certificates'
import { TeamError, type Actor } from './errors'
import { loadRolePresets } from './roles'
import { reconcileSoon } from './provisioning/reconcile'

// Controller members: invite, resend, change, suspend, reactivate, remove (offboarding). Higher roles manage lower
// ones; bootstrap owners (CONTROLLER_OWNER_EMAILS) can't be removed, suspended or demoted. A member's scopes default to
// their role's and can be customised, but never beyond what the editor holds. At least one active administrator always
// remains. Every change is audited.

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const MAX_ACCESS_DAYS = 2 * 365

const audit = (actor: Actor | null, u: Pick<ControllerUser, 'id' | 'email'>, action: string, summary: string, req?: Request | null, metadata?: Record<string, unknown>) =>
  controllerAudit({ actorId: actor?.userId ?? null, actorEmail: actor?.email ?? null, action, entityType: 'controller_user', entityId: u.id, summary, metadata: { member_email: u.email, ...metadata }, request: req ?? null })

function requireTeamWrite(actor: Actor) {
  if (!hasControllerScope(actor, 'team:write')) throw new TeamError(403, 'Your role can’t change the team.')
}

async function target(actor: Actor, id: string): Promise<ControllerUser> {
  requireTeamWrite(actor)
  const u = await getControllerUser(id)
  if (!u) throw new TeamError(404, 'Member not found.')
  if (u.id === actor.userId) throw new TeamError(403, 'You can’t change your own membership here.')
  if (u.owner) throw new TeamError(403, 'Bootstrap owners can’t be changed from the panel.')
  if (!canManage({ id: actor.userId, role: actor.role, scopes: actor.scopes, preset: actor.preset }, { id: u.id, role: u.role, owner: u.owner })) throw new TeamError(403, `A ${ROLE_LABELS[actor.role].toLowerCase()} can’t change a ${ROLE_LABELS[u.role].toLowerCase()}.`)
  return u
}

function accessExpiry(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '') return null
  const d = new Date(String(raw))
  if (Number.isNaN(d.getTime()) || d.getTime() <= Date.now() || d.getTime() > Date.now() + MAX_ACCESS_DAYS * 86_400_000) throw new TeamError(400, 'Pick an access end date in the next two years.')
  return d.toISOString()
}

function roleFor(actor: Actor, raw: unknown): ControllerRole {
  if (!isControllerRole(raw)) throw new TeamError(400, 'Pick a role.')
  if (!assignableRoles(actor).includes(raw)) throw new TeamError(403, `You can’t give the ${ROLE_LABELS[raw].toLowerCase()} role.`)
  return raw
}

/** Demoting, suspending or removing an active administrator needs another active one left. */
async function keepAnAdministrator(u: ControllerUser) {
  if (u.role !== 'administrator' || u.status !== 'active') return
  const r = await queryOne<{ n: number | string }>(`SELECT count(*)::int AS n FROM controller_users WHERE role = 'administrator' AND status = 'active' AND id <> $1`, [u.id])
  if (!(Number(r?.n) > 0)) throw new TeamError(409, 'At least one active administrator must remain.')
}

/** A member can only give or take scopes they hold themselves. */
function assertGrantable(actor: Actor, before: readonly string[], after: readonly string[]) {
  const no = ungrantableScopes(actor, before, after)
  if (no.length) throw new TeamError(403, `You can’t change scopes you don’t hold: ${no.map(scopeLabel).join(', ')}.`)
}

async function sendInvite(actor: Actor, u: Pick<ControllerUser, 'id' | 'email' | 'role'>): Promise<string> {
  const inv = newInviteToken()
  await query(`UPDATE controller_users SET invite_token_hash = $2, invite_expires_at = $3, invited_at = now(), updated_at = now() WHERE id = $1`, [u.id, inv.hash, inv.expiresAt])
  await sendControllerInvite({ email: u.email, role: u.role, inviter: actor.email, token: inv.token, expiresAt: inv.expiresAt })
  return inv.expiresAt
}

/** Gives the member a certificate when they have no live one. Never fails the caller: an administrator can re-issue it. */
async function ensureCertificate(actor: Actor | null, u: Pick<ControllerUser, 'id' | 'email' | 'name'>): Promise<boolean> {
  try {
    if (await hasLiveCertificate(u.id)) return false
    await issueMemberCertificate({ id: u.id, email: u.email, name: u.name }, actor?.userId ?? null)
    return true
  } catch (err) {
    console.warn('[controller-team] certificate issuance failed for', u.email, (err as Error)?.message)
    return false
  }
}

export async function inviteMember(actor: Actor, input: { email?: unknown; role?: unknown; name?: unknown; accessExpiresAt?: unknown }, req?: Request | null): Promise<ControllerUser> {
  requireTeamWrite(actor)
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : ''
  if (!EMAIL_RE.test(email) || email.length > 254) throw new TeamError(400, 'Enter a valid email address.')
  if (isOwnerEmail(email)) throw new TeamError(409, 'This address is a bootstrap owner: it sets itself up at the controller sign-in.')
  const role = roleFor(actor, input.role)
  assertGrantable(actor, [], roleScopes(role, await loadRolePresets()))
  const name = cleanName(input.name)
  const access = accessExpiry(input.accessExpiresAt)
  const existing = await getControllerUserByEmail(email)
  if (existing && existing.status !== 'removed') throw new TeamError(409, `${email} is already a member (${existing.status}).`)
  if (existing) {
    // Re-inviting someone who was removed: a clean start, nothing they set up before carries over.
    await query(`DELETE FROM controller_passkeys WHERE user_id = $1`, [existing.id])
    await query(`DELETE FROM controller_recovery_codes WHERE user_id = $1`, [existing.id])
    await query(
      `UPDATE controller_users SET role = $2, name = $3, status = 'invited', invited_by = $4, access_expires_at = $5, email_verified_at = NULL,
              scopes = NULL, totp_secret_enc = NULL, totp_enrolled_at = NULL, totp_step_at = NULL, recovery_codes_at = NULL, terms_accepted_at = NULL,
              onboarded_at = NULL, suspended_at = NULL, removed_at = NULL, updated_at = now() WHERE id = $1`,
      [existing.id, role, name, actor.userId, access]
    )
  } else {
    await query(`INSERT INTO controller_users (email, name, role, status, invited_by, access_expires_at) VALUES ($1, $2, $3, 'invited', $4, $5)`, [email, name, role, actor.userId, access])
  }
  const u = (await getControllerUserByEmail(email))!
  const until = await sendInvite(actor, u)
  const certificate = await ensureCertificate(actor, u)
  void audit(actor, u, 'member_invited', `Invited ${email} as ${ROLE_LABELS[role]}`, req, { role, invite_expires_at: until, access_expires_at: access, certificate_issued: certificate })
  return (await getControllerUser(u.id))!
}

export async function resendInvite(actor: Actor, id: string, req?: Request | null): Promise<ControllerUser> {
  const u = await target(actor, id)
  if (u.status !== 'invited' && u.status !== 'onboarding') throw new TeamError(409, 'Only a pending invitation can be resent.')
  const until = await sendInvite(actor, u)
  const certificate = await ensureCertificate(actor, u)
  void audit(actor, u, 'invite_resent', `Resent the invitation to ${u.email}`, req, { invite_expires_at: until, certificate_issued: certificate })
  return (await getControllerUser(u.id))!
}

export async function updateMember(actor: Actor, id: string, input: { role?: unknown; name?: unknown; accessExpiresAt?: unknown }, req?: Request | null): Promise<ControllerUser> {
  const u = await target(actor, id)
  const changes: Record<string, unknown> = {}
  if (input.role !== undefined && input.role !== u.role) {
    const role = roleFor(actor, input.role)
    // A new role starts from its own preset: custom scopes don't carry over.
    assertGrantable(actor, effectiveScopes(u), roleScopes(role, await loadRolePresets()))
    if (role !== 'administrator') await keepAnAdministrator(u)
    changes.role = role
    if (u.scopes) changes.scopes = null
  }
  if (input.name !== undefined) {
    const name = cleanName(input.name)
    if (!name) throw new TeamError(400, 'Enter a name.')
    if (name !== u.name) changes.name = name
  }
  if (input.accessExpiresAt !== undefined) changes.access_expires_at = accessExpiry(input.accessExpiresAt)
  if (!Object.keys(changes).length) return u
  const cols = Object.keys(changes)
  await query(`UPDATE controller_users SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')}, updated_at = now() WHERE id = $1`, [u.id, ...cols.map(c => changes[c])])
  void audit(actor, u, 'member_updated', `Changed ${u.email}: ${cols.join(', ')}`, req, { before: { role: u.role, name: u.name, access_expires_at: u.access_expires_at, scopes: u.scopes }, after: changes })
  // The new role's GitHub, Azure and AWS access follows (provisioning/).
  if (changes.role) reconcileSoon(u.id, 'role_changed', actor, req)
  return (await getControllerUser(u.id))!
}

/** Sets or corrects a member's GitHub username for them (empty removes it). They are told by email. */
export async function setMemberGithubLogin(actor: Actor, id: string, raw: unknown, req?: Request | null): Promise<ControllerUser> {
  const u = await target(actor, id)
  if (u.status === 'removed') throw new TeamError(409, 'This member was removed.')
  const login = await checkGithubLogin(u.id, raw)
  if (login === (u.github_login || null)) return u
  await saveGithubLogin(u.id, login)
  const told = await sendGithubLoginNotice({ email: u.email, name: u.name, login, by: actor.email }).then(
    () => true,
    err => {
      console.warn('[controller-team] GitHub username notice not sent to', u.email, (err as Error)?.message)
      return false
    }
  )
  void audit(actor, u, 'member_github_changed', login ? `Set ${u.email}'s GitHub username to ${login}` : `Removed ${u.email}'s GitHub username`, req, {
    before: { github_login: u.github_login },
    after: { github_login: login },
    member_emailed: told,
  })
  reconcileSoon(u.id, 'github_login', actor, req)
  return (await getControllerUser(u.id))!
}

/** Customise a member's scopes (an array from the catalog) or reset them to their role's preset (null). Administrators
 *  follow the Administrator role and can't be customised one by one. */
export async function setMemberScopes(actor: Actor, id: string, raw: unknown, req?: Request | null): Promise<ControllerUser> {
  const u = await target(actor, id)
  if (u.role === 'administrator') throw new TeamError(400, 'Administrators follow the Administrator role: edit it on the Roles tab.')
  let next: ControllerScope[] | null = null
  if (raw !== null) {
    const picked = normalizeScopes(raw, true)
    if (!picked) throw new TeamError(400, 'Pick scopes from the list.')
    next = withLockedScopes(u.role, picked)
    if (next.includes('access:approve') && actor.role !== 'administrator') throw new TeamError(403, 'Only an administrator can give the right to approve cloud access.')
  }
  const before = effectiveScopes(u)
  const preset = presetScopes(u.role, u.preset)
  const after = next ?? preset
  assertGrantable(actor, before, after)
  // Same as the role's preset: store nothing, so later preset changes keep applying.
  const stored = next && !sameScopes(next, preset) ? next : null
  if (sameScopes(before, after) && !!u.scopes === !!stored) return u
  await query(`UPDATE controller_users SET scopes = $2::jsonb, updated_at = now() WHERE id = $1`, [u.id, stored ? JSON.stringify(stored) : null])
  void audit(actor, u, 'member_scopes_changed', stored ? `Customised ${u.email}'s scopes` : `Reset ${u.email}'s scopes to the ${ROLE_LABELS[u.role]} role`, req, {
    before: { scopes: before, custom: !!u.scopes },
    after: { scopes: after, custom: !!stored },
  })
  return (await getControllerUser(u.id))!
}

export async function suspendMember(actor: Actor, id: string, req?: Request | null): Promise<ControllerUser> {
  const u = await target(actor, id)
  if (u.status !== 'active') throw new TeamError(409, 'Only an active member can be suspended.')
  await keepAnAdministrator(u)
  await query(`UPDATE controller_users SET status = 'suspended', suspended_at = now(), updated_at = now() WHERE id = $1`, [u.id])
  const sessions = await revokeAllControllerSessions(u.id, 'suspended')
  const certificates = await revokeMemberCertificates(u.id, actor.userId, 'suspended')
  // Suspension takes every cloud grant back too; reactivation gives the role's access again.
  const grants = await revokeAllGrantsFor(u.id, actor, 'suspended', req)
  const terminals = await revokeMemberDevices(u.id, 'suspended')
  void audit(actor, u, 'member_suspended', `Suspended ${u.email}`, req, { sessions_revoked: sessions, certificates_revoked: certificates, grants_revoked: grants, terminals_revoked: terminals })
  return (await getControllerUser(u.id))!
}

export async function reactivateMember(actor: Actor, id: string, req?: Request | null): Promise<ControllerUser> {
  const u = await target(actor, id)
  if (u.status !== 'suspended') throw new TeamError(409, 'Only a suspended member can be reactivated.')
  if (u.access_expires_at && new Date(u.access_expires_at).getTime() <= Date.now()) throw new TeamError(409, 'Their access end date has passed. Set a new one first.')
  await query(`UPDATE controller_users SET status = 'active', suspended_at = NULL, updated_at = now() WHERE id = $1`, [u.id])
  // Suspension revoked their certificate: a fresh one goes out with the reactivation.
  const certificate = await ensureCertificate(actor, u)
  void audit(actor, u, 'member_reactivated', `Reactivated ${u.email}`, req, { certificate_issued: certificate })
  reconcileSoon(u.id, 'reactivated', actor, req)
  return (await getControllerUser(u.id))!
}

/** Offboarding in one action: the membership, every controller session and every cloud grant. */
export async function removeMember(actor: Actor, id: string, req?: Request | null): Promise<{ member: ControllerUser; sessions: number; grants: number }> {
  const u = await target(actor, id)
  if (u.status === 'removed') throw new TeamError(409, 'Already removed.')
  await keepAnAdministrator(u)
  await query(`UPDATE controller_users SET status = 'removed', removed_at = now(), invite_token_hash = NULL, updated_at = now() WHERE id = $1`, [u.id])
  const sessions = await revokeAllControllerSessions(u.id, 'removed')
  const grants = await revokeAllGrantsFor(u.id, actor, 'offboarded', req)
  const certificates = await revokeMemberCertificates(u.id, actor.userId, 'removed')
  const terminals = await revokeMemberDevices(u.id, 'removed')
  void audit(actor, u, 'member_removed', u.status === 'active' || u.status === 'suspended' ? `Offboarded ${u.email}` : `Withdrew the invitation to ${u.email}`, req, {
    sessions_revoked: sessions,
    grants_revoked: grants,
    certificates_revoked: certificates,
    terminals_revoked: terminals,
  })
  return { member: (await getControllerUser(u.id))!, sessions, grants }
}

/** Issues a new certificate (the previous one stops working) and mails the portal invite. Unlike the invite hook, a failure shows. */
export async function reissueCertificate(actor: Actor, id: string, req?: Request | null): Promise<{ serial: string; expires_at: string; portal_url: string }> {
  const u = await target(actor, id)
  if (u.status === 'removed') throw new TeamError(409, 'A removed member can’t have a certificate.')
  let c: Awaited<ReturnType<typeof issueMemberCertificate>>
  try {
    c = await issueMemberCertificate({ id: u.id, email: u.email, name: u.name }, actor.userId)
  } catch (err) {
    console.error('[controller-team] certificate issuance failed for', u.email, (err as Error)?.message)
    throw new TeamError(502, 'The certificate could not be issued. Try again.')
  }
  void audit(actor, u, 'member_certificate_issued', `Issued a controller certificate to ${u.email}`, req, { serial: c.serial, expires_at: c.expiresAt })
  return { serial: c.serial, expires_at: c.expiresAt, portal_url: c.portalUrl }
}

/** Revokes the member's certificate now: it stops working and their sessions end. */
export async function revokeCertificate(actor: Actor, id: string, req?: Request | null): Promise<{ ok: true }> {
  const u = await target(actor, id)
  const revoked = await revokeMemberCertificates(u.id, actor.userId, 'revoked_by_admin')
  // A revoked certificate often means a lost laptop: its terminals go too.
  const terminals = await revokeMemberDevices(u.id, 'certificate_revoked')
  void audit(actor, u, 'member_certificate_revoked', `Revoked ${u.email}'s controller certificate`, req, { certificates_revoked: revoked, terminals_revoked: terminals })
  return { ok: true }
}

/** The daily sweep: members past their access end date are suspended, signed out and lose their cloud access. */
export async function expireDueMembers(): Promise<number> {
  const due = (await queryMany<{ id: string; email: string }>(`SELECT id::text, email FROM controller_users WHERE status = 'active' AND access_expires_at IS NOT NULL AND access_expires_at <= now()`)) || []
  for (const u of due) {
    if (isOwnerEmail(u.email)) continue
    await query(`UPDATE controller_users SET status = 'suspended', suspended_at = now(), updated_at = now() WHERE id = $1 AND status = 'active'`, [u.id])
    const sessions = await revokeAllControllerSessions(u.id, 'access_expired')
    const grants = await revokeAllGrantsFor(u.id, null, 'access_expired')
    const certificates = await revokeMemberCertificates(u.id, null, 'access_expired')
    const terminals = await revokeMemberDevices(u.id, 'access_expired')
    void audit(null, u, 'member_expired', `${u.email}'s controller access ended`, null, { sessions_revoked: sessions, grants_revoked: grants, certificates_revoked: certificates, terminals_revoked: terminals })
  }
  return due.length
}
