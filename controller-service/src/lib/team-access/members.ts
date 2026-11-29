import { query, queryMany } from '@/lib/shared/db'
import { controllerAudit } from '@/lib/controller-auth/audit'
import { sendControllerInvite } from '@/lib/controller-auth/emails'
import { assignableRoles, canManage, hasControllerScope, isControllerRole, ROLE_LABELS, type ControllerRole } from '@/lib/controller-auth/roles'
import { revokeAllControllerSessions } from '@/lib/controller-auth/sessions'
import { cleanName, getControllerUser, getControllerUserByEmail, isOwnerEmail, newInviteToken, type ControllerUser } from '@/lib/controller-auth/users'
import { revokeAllGrantsFor } from './grants'
import { TeamError, type Actor } from './errors'

// Controller members: invite, resend, change, suspend, reactivate, remove (offboarding). Higher roles manage lower
// ones; bootstrap owners (CONTROLLER_OWNER_EMAILS) can't be removed, suspended or demoted. Every change is audited.

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const MAX_ACCESS_DAYS = 2 * 365

const audit = (actor: Actor | null, u: Pick<ControllerUser, 'id' | 'email'>, action: string, summary: string, req?: Request | null, metadata?: Record<string, unknown>) =>
  controllerAudit({ actorId: actor?.userId ?? null, actorEmail: actor?.email ?? null, action, entityType: 'controller_user', entityId: u.id, summary, metadata: { member_email: u.email, ...metadata }, request: req ?? null })

function requireTeamWrite(actor: Actor) {
  if (!hasControllerScope(actor.role, 'team:write')) throw new TeamError(403, 'Your role can’t change the team.')
}

async function target(actor: Actor, id: string): Promise<ControllerUser> {
  requireTeamWrite(actor)
  const u = await getControllerUser(id)
  if (!u) throw new TeamError(404, 'Member not found.')
  if (u.id === actor.userId) throw new TeamError(403, 'You can’t change your own membership here.')
  if (u.owner) throw new TeamError(403, 'Bootstrap owners can’t be changed from the panel.')
  if (!canManage({ id: actor.userId, role: actor.role }, { id: u.id, role: u.role, owner: u.owner })) throw new TeamError(403, `A ${ROLE_LABELS[actor.role].toLowerCase()} can’t change a ${ROLE_LABELS[u.role].toLowerCase()}.`)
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
  if (!assignableRoles(actor.role).includes(raw)) throw new TeamError(403, `You can’t give the ${ROLE_LABELS[raw].toLowerCase()} role.`)
  return raw
}

async function sendInvite(actor: Actor, u: Pick<ControllerUser, 'id' | 'email' | 'role'>): Promise<string> {
  const inv = newInviteToken()
  await query(`UPDATE controller_users SET invite_token_hash = $2, invite_expires_at = $3, invited_at = now(), updated_at = now() WHERE id = $1`, [u.id, inv.hash, inv.expiresAt])
  await sendControllerInvite({ email: u.email, role: u.role, inviter: actor.email, token: inv.token, expiresAt: inv.expiresAt })
  return inv.expiresAt
}

export async function inviteMember(actor: Actor, input: { email?: unknown; role?: unknown; name?: unknown; accessExpiresAt?: unknown }, req?: Request | null): Promise<ControllerUser> {
  requireTeamWrite(actor)
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : ''
  if (!EMAIL_RE.test(email) || email.length > 254) throw new TeamError(400, 'Enter a valid email address.')
  if (isOwnerEmail(email)) throw new TeamError(409, 'This address is a bootstrap owner: it sets itself up at the controller sign-in.')
  const role = roleFor(actor, input.role)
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
              totp_secret_enc = NULL, totp_enrolled_at = NULL, totp_step_at = NULL, recovery_codes_at = NULL, terms_accepted_at = NULL,
              onboarded_at = NULL, suspended_at = NULL, removed_at = NULL, updated_at = now() WHERE id = $1`,
      [existing.id, role, name, actor.userId, access]
    )
  } else {
    await query(`INSERT INTO controller_users (email, name, role, status, invited_by, access_expires_at) VALUES ($1, $2, $3, 'invited', $4, $5)`, [email, name, role, actor.userId, access])
  }
  const u = (await getControllerUserByEmail(email))!
  const until = await sendInvite(actor, u)
  void audit(actor, u, 'member_invited', `Invited ${email} as ${ROLE_LABELS[role]}`, req, { role, invite_expires_at: until, access_expires_at: access })
  return (await getControllerUser(u.id))!
}

export async function resendInvite(actor: Actor, id: string, req?: Request | null): Promise<ControllerUser> {
  const u = await target(actor, id)
  if (u.status !== 'invited' && u.status !== 'onboarding') throw new TeamError(409, 'Only a pending invitation can be resent.')
  const until = await sendInvite(actor, u)
  void audit(actor, u, 'invite_resent', `Resent the invitation to ${u.email}`, req, { invite_expires_at: until })
  return (await getControllerUser(u.id))!
}

export async function updateMember(actor: Actor, id: string, input: { role?: unknown; name?: unknown; accessExpiresAt?: unknown }, req?: Request | null): Promise<ControllerUser> {
  const u = await target(actor, id)
  const changes: Record<string, unknown> = {}
  if (input.role !== undefined && input.role !== u.role) changes.role = roleFor(actor, input.role)
  if (input.name !== undefined) {
    const name = cleanName(input.name)
    if (!name) throw new TeamError(400, 'Enter a name.')
    if (name !== u.name) changes.name = name
  }
  if (input.accessExpiresAt !== undefined) changes.access_expires_at = accessExpiry(input.accessExpiresAt)
  if (!Object.keys(changes).length) return u
  const cols = Object.keys(changes)
  await query(`UPDATE controller_users SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')}, updated_at = now() WHERE id = $1`, [u.id, ...cols.map(c => changes[c])])
  void audit(actor, u, 'member_updated', `Changed ${u.email}: ${cols.join(', ')}`, req, { before: { role: u.role, name: u.name, access_expires_at: u.access_expires_at }, after: changes })
  return (await getControllerUser(u.id))!
}

export async function suspendMember(actor: Actor, id: string, req?: Request | null): Promise<ControllerUser> {
  const u = await target(actor, id)
  if (u.status !== 'active') throw new TeamError(409, 'Only an active member can be suspended.')
  await query(`UPDATE controller_users SET status = 'suspended', suspended_at = now(), updated_at = now() WHERE id = $1`, [u.id])
  const sessions = await revokeAllControllerSessions(u.id, 'suspended')
  void audit(actor, u, 'member_suspended', `Suspended ${u.email}`, req, { sessions_revoked: sessions })
  return (await getControllerUser(u.id))!
}

export async function reactivateMember(actor: Actor, id: string, req?: Request | null): Promise<ControllerUser> {
  const u = await target(actor, id)
  if (u.status !== 'suspended') throw new TeamError(409, 'Only a suspended member can be reactivated.')
  if (u.access_expires_at && new Date(u.access_expires_at).getTime() <= Date.now()) throw new TeamError(409, 'Their access end date has passed. Set a new one first.')
  await query(`UPDATE controller_users SET status = 'active', suspended_at = NULL, updated_at = now() WHERE id = $1`, [u.id])
  void audit(actor, u, 'member_reactivated', `Reactivated ${u.email}`, req)
  return (await getControllerUser(u.id))!
}

/** Offboarding in one action: the membership, every controller session and every cloud grant. */
export async function removeMember(actor: Actor, id: string, req?: Request | null): Promise<{ member: ControllerUser; sessions: number; grants: number }> {
  const u = await target(actor, id)
  if (u.status === 'removed') throw new TeamError(409, 'Already removed.')
  await query(`UPDATE controller_users SET status = 'removed', removed_at = now(), invite_token_hash = NULL, updated_at = now() WHERE id = $1`, [u.id])
  const sessions = await revokeAllControllerSessions(u.id, 'removed')
  const grants = await revokeAllGrantsFor(u.id, actor, 'offboarded', req)
  void audit(actor, u, 'member_removed', u.status === 'active' || u.status === 'suspended' ? `Offboarded ${u.email}` : `Withdrew the invitation to ${u.email}`, req, {
    sessions_revoked: sessions,
    grants_revoked: grants,
  })
  return { member: (await getControllerUser(u.id))!, sessions, grants }
}

/** The daily sweep: members past their access end date are suspended, signed out and lose their cloud access. */
export async function expireDueMembers(): Promise<number> {
  const due = (await queryMany<{ id: string; email: string }>(`SELECT id::text, email FROM controller_users WHERE status = 'active' AND access_expires_at IS NOT NULL AND access_expires_at <= now()`)) || []
  for (const u of due) {
    if (isOwnerEmail(u.email)) continue
    await query(`UPDATE controller_users SET status = 'suspended', suspended_at = now(), updated_at = now() WHERE id = $1 AND status = 'active'`, [u.id])
    const sessions = await revokeAllControllerSessions(u.id, 'access_expired')
    const grants = await revokeAllGrantsFor(u.id, null, 'access_expired')
    void audit(null, u, 'member_expired', `${u.email}'s controller access ended`, null, { sessions_revoked: sessions, grants_revoked: grants })
  }
  return due.length
}
