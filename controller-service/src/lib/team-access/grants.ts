import { query, queryMany, queryOne } from '@/lib/shared/db'
import { controllerAudit } from '@/lib/controller-auth/audit'
import { canManage, hasControllerScope } from '@/lib/controller-auth/roles'
import { getControllerUser, type ControllerUser } from '@/lib/controller-auth/users'
import { connectorFor, type ConnectorId } from './connectors'
import { TeamError, type Actor } from './errors'

// Cloud access grants: requested → approved → active → revoking → revoked, plus failed. An administrator approves each
// one (behind the controller step-up); expiry and offboarding revoke them. Every change is audited.

export type GrantState = 'requested' | 'approved' | 'active' | 'revoking' | 'revoked' | 'failed'
export const OPEN_STATES: GrantState[] = ['requested', 'approved', 'active', 'revoking']
const MAX_GRANT_DAYS = 365

export interface AccessGrant {
  id: string
  user_id: string
  user_email: string
  user_name: string | null
  connector: ConnectorId
  target: string
  state: GrantState
  reason: string | null
  expires_at: string | null
  requested_by: string | null
  requested_by_email: string | null
  approved_by: string | null
  approved_by_email: string | null
  approved_at: string | null
  activated_at: string | null
  revoked_at: string | null
  external_ref: Record<string, unknown>
  error: string | null
  created_at: string
  /** manual = asked for and approved; role = given by the member's role (provisioning/). */
  origin: 'manual' | 'role'
  attempts: number
  next_attempt_at: string | null
}

const SELECT = `
  SELECT g.id::text, g.user_id::text, u.email AS user_email, u.name AS user_name, g.connector, g.target, g.state, g.reason, g.expires_at,
         g.requested_by::text, rq.email AS requested_by_email, g.approved_by::text, ap.email AS approved_by_email, g.approved_at,
         g.activated_at, g.revoked_at, g.external_ref, g.error, g.created_at, g.origin, g.attempts, g.next_attempt_at
    FROM access_grants g
    JOIN controller_users u ON u.id = g.user_id
    LEFT JOIN controller_users rq ON rq.id = g.requested_by
    LEFT JOIN controller_users ap ON ap.id = g.approved_by`

export async function listGrants(f: { userId?: string } = {}): Promise<AccessGrant[]> {
  const rows = f.userId
    ? await queryMany<AccessGrant>(`${SELECT} WHERE g.user_id = $1 ORDER BY g.created_at DESC`, [f.userId])
    : await queryMany<AccessGrant>(`${SELECT} ORDER BY (g.state IN ('revoked')), g.created_at DESC LIMIT 500`)
  return rows || []
}

export async function getGrant(id: string): Promise<AccessGrant | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  return queryOne<AccessGrant>(`${SELECT} WHERE g.id = $1`, [id])
}

export const member = (u: ControllerUser) => ({ id: u.id, email: u.email, name: u.name, githubLogin: u.github_login })

export function audit(actor: Actor | null, g: Pick<AccessGrant, 'id' | 'user_id' | 'connector' | 'target'>, action: string, summary: string, req?: Request | null, metadata?: Record<string, unknown>) {
  return controllerAudit({
    actorId: actor?.userId ?? null,
    actorEmail: actor?.email ?? null,
    action,
    entityType: 'access_grant',
    entityId: g.id,
    summary,
    metadata: { member_id: g.user_id, connector: g.connector, target: g.target, ...metadata },
    request: req ?? null,
  })
}

/** May the actor act on this member's grants: themselves, anyone they manage, or anyone for an administrator. */
function mayHandle(actor: Actor, target: ControllerUser): boolean {
  if (!hasControllerScope(actor, 'team:write')) return false
  return actor.role === 'administrator' || actor.userId === target.id || canManage({ id: actor.userId, role: actor.role, scopes: actor.scopes, preset: actor.preset }, { id: target.id, role: target.role, owner: target.owner })
}

export async function requestGrant(
  actor: Actor,
  input: { userId?: unknown; connector?: unknown; target?: unknown; expiresAt?: unknown; reason?: unknown },
  req?: Request | null
): Promise<AccessGrant> {
  const c = connectorFor(input.connector)
  if (!c) throw new TeamError(400, 'Pick a connector.')
  const target = typeof input.target === 'string' ? input.target.trim() : ''
  if (!c.status().targets.some(t => t.id === target)) throw new TeamError(400, `${target || 'That target'} is not on the ${c.label} allowlist.`)
  const u = typeof input.userId === 'string' ? await getControllerUser(input.userId) : null
  if (!u || u.status !== 'active') throw new TeamError(400, 'Access can only be given to an active member.')
  if (!mayHandle(actor, u)) throw new TeamError(403, 'You can’t request access for this member.')
  let expiresAt: string | null = null
  if (input.expiresAt) {
    const d = new Date(String(input.expiresAt))
    if (Number.isNaN(d.getTime()) || d.getTime() <= Date.now() || d.getTime() > Date.now() + MAX_GRANT_DAYS * 86_400_000) {
      throw new TeamError(400, `Pick an expiry in the next ${MAX_GRANT_DAYS} days.`)
    }
    expiresAt = d.toISOString()
  }
  const reason = typeof input.reason === 'string' ? input.reason.trim().slice(0, 500) || null : null
  let row: { id: string } | null
  try {
    row = await queryOne<{ id: string }>(
      `INSERT INTO access_grants (user_id, connector, target, state, reason, expires_at, requested_by) VALUES ($1, $2, $3, 'requested', $4, $5, $6) RETURNING id::text`,
      [u.id, c.id, target, reason, expiresAt, actor.userId]
    )
  } catch (err) {
    if ((err as { code?: string })?.code === '23505') throw new TeamError(409, `${u.email} already has open ${c.label} access to ${target}.`)
    throw err
  }
  const g = (await getGrant(row!.id))!
  void audit(actor, g, 'grant_requested', `Requested ${c.label} ${target} for ${u.email}`, req, { expires_at: expiresAt, reason })
  return g
}

/** Approve and give the access. Only an administrator; a connector that isn't configured leaves it requested. */
export async function approveGrant(actor: Actor, id: string, req?: Request | null): Promise<AccessGrant> {
  if (!hasControllerScope(actor, 'access:approve')) throw new TeamError(403, 'Only an administrator approves cloud access.')
  const g = await getGrant(id)
  if (!g) throw new TeamError(404, 'Grant not found.')
  if (g.state !== 'requested' && !(g.state === 'failed' && !g.activated_at)) throw new TeamError(409, `This grant is ${g.state}.`)
  const c = connectorFor(g.connector)!
  if (!c.status().configured) throw new TeamError(409, `${c.label} is not configured yet, so the grant stays requested. See Connectors.`)
  const u = await getControllerUser(g.user_id)
  if (!u || u.status !== 'active') throw new TeamError(409, 'The member is no longer active.')
  const claimed = await queryOne<{ id: string }>(
    `UPDATE access_grants SET state = 'approved', approved_by = $2, approved_at = now(), error = NULL, updated_at = now()
      WHERE id = $1 AND state IN ('requested', 'failed') RETURNING id::text`,
    [g.id, actor.userId]
  )
  if (!claimed) throw new TeamError(409, 'This grant changed meanwhile. Reload.')
  void audit(actor, g, 'grant_approved', `Approved ${c.label} ${g.target} for ${u.email}`, req)
  await activateGrant(actor, g, u, req)
  return (await getGrant(g.id))!
}

/** Gives an approved grant through its connector: active, or failed with the connector's message. */
export async function activateGrant(actor: Actor | null, g: AccessGrant, u: ControllerUser, req?: Request | null): Promise<boolean> {
  const c = connectorFor(g.connector)!
  try {
    const ref = await c.grant(member(u), g.target)
    await query(`UPDATE access_grants SET state = 'active', activated_at = now(), external_ref = $2::jsonb, updated_at = now() WHERE id = $1`, [g.id, JSON.stringify(ref)])
    void audit(actor, g, 'grant_activated', `${c.label} ${g.target} is active for ${u.email}`, req, { external_ref: ref })
    return true
  } catch (err) {
    const msg = (err as Error)?.message?.slice(0, 500) || 'The connector failed.'
    await query(`UPDATE access_grants SET state = 'failed', error = $2, updated_at = now() WHERE id = $1`, [g.id, msg])
    void audit(actor, g, 'grant_failed', `${c.label} ${g.target} could not be given to ${u.email}`, req, { error: msg })
    return false
  }
}

export async function rejectGrant(actor: Actor, id: string, req?: Request | null): Promise<AccessGrant> {
  if (!hasControllerScope(actor, 'access:approve')) throw new TeamError(403, 'Only an administrator decides on cloud access.')
  const g = await getGrant(id)
  if (!g) throw new TeamError(404, 'Grant not found.')
  const r = await queryOne<{ id: string }>(
    `UPDATE access_grants SET state = 'revoked', revoked_by = $2, revoked_at = now(), error = 'rejected', updated_at = now() WHERE id = $1 AND state = 'requested' RETURNING id::text`,
    [g.id, actor.userId]
  )
  if (!r) throw new TeamError(409, `This grant is ${g.state}.`)
  void audit(actor, g, 'grant_rejected', `Rejected ${g.connector} ${g.target} for ${g.user_email}`, req)
  return (await getGrant(g.id))!
}

/** A team grant made after a role change doesn't know an earlier one brought the member into the organisation. */
async function withOrgProvenance(g: AccessGrant): Promise<Record<string, unknown>> {
  const ref = g.external_ref || {}
  if (g.connector !== 'github' || g.target.startsWith('repo:') || ref.addedToOrg || ref.preexisting || typeof ref.login !== 'string') return ref
  const brought = await queryOne<{ yes: number }>(
    `SELECT 1 AS yes FROM access_grants WHERE user_id = $1 AND connector = 'github' AND external_ref->>'addedToOrg' = 'true' AND lower(external_ref->>'login') = lower($2) LIMIT 1`,
    [g.user_id, ref.login]
  )
  return brought ? { ...ref, addedToOrg: true } : ref
}

/** Takes the access back. actor null = the system (expiry, offboarding, the role's access). */
export async function revokeOne(actor: Actor | null, g: AccessGrant, why: string, req?: Request | null): Promise<AccessGrant> {
  const c = connectorFor(g.connector)!
  const given = g.state === 'active' || g.state === 'revoking' || (g.state === 'failed' && !!g.activated_at)
  if (!given) {
    await query(`UPDATE access_grants SET state = 'revoked', revoked_by = $2, revoked_at = now(), updated_at = now() WHERE id = $1 AND state <> 'revoked'`, [g.id, actor?.userId ?? null])
    void audit(actor, g, 'grant_revoked', `Withdrew ${c.label} ${g.target} for ${g.user_email} (${why})`, req, { why })
    return (await getGrant(g.id))!
  }
  await query(`UPDATE access_grants SET state = 'revoking', revoked_by = $2, updated_at = now() WHERE id = $1`, [g.id, actor?.userId ?? null])
  try {
    const u = await getControllerUser(g.user_id)
    await c.revoke(u ? member(u) : { id: g.user_id, email: g.user_email, name: g.user_name }, g.target, await withOrgProvenance(g))
    await query(`UPDATE access_grants SET state = 'revoked', revoked_at = now(), error = NULL, updated_at = now() WHERE id = $1`, [g.id])
    void audit(actor, g, 'grant_revoked', `Revoked ${c.label} ${g.target} for ${g.user_email} (${why})`, req, { why })
  } catch (err) {
    const msg = (err as Error)?.message?.slice(0, 500) || 'The connector failed.'
    await query(`UPDATE access_grants SET state = 'failed', error = $2, updated_at = now() WHERE id = $1`, [g.id, msg])
    void audit(actor, g, 'grant_revoke_failed', `Could not revoke ${c.label} ${g.target} for ${g.user_email}`, req, { why, error: msg })
  }
  return (await getGrant(g.id))!
}

export async function revokeGrant(actor: Actor, id: string, req?: Request | null): Promise<AccessGrant> {
  const g = await getGrant(id)
  if (!g) throw new TeamError(404, 'Grant not found.')
  if (g.state === 'revoked') throw new TeamError(409, 'This grant is already revoked.')
  const u = await getControllerUser(g.user_id)
  if (!u || !mayHandle(actor, u)) throw new TeamError(403, 'You can’t change this member’s access.')
  return revokeOne(actor, g, 'revoked', req)
}

/** Offboarding, suspension by expiry: every open grant of a member. */
export async function revokeAllGrantsFor(userId: string, actor: Actor | null, why: string, req?: Request | null): Promise<number> {
  const open = (await listGrants({ userId })).filter(g => OPEN_STATES.includes(g.state) || (g.state === 'failed' && !!g.activated_at))
  for (const g of open) await revokeOne(actor, g, why, req)
  return open.length
}

/** The daily sweep: active grants past their expiry. */
export async function expireDueGrants(): Promise<{ revoked: number; failed: number }> {
  const due = (await queryMany<{ id: string }>(`SELECT id::text FROM access_grants WHERE state = 'active' AND expires_at IS NOT NULL AND expires_at <= now()`)) || []
  let revoked = 0
  let failed = 0
  for (const { id } of due) {
    const g = await getGrant(id)
    if (!g) continue
    const after = await revokeOne(null, g, 'expired')
    if (after.state === 'revoked') revoked++
    else failed++
  }
  return { revoked, failed }
}
