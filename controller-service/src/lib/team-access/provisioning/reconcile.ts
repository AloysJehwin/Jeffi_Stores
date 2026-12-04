import { query, queryMany, queryOne } from '@/lib/shared/db'
import { controllerAudit } from '@/lib/controller-auth/audit'
import { hasControllerScope, ROLE_LABELS, isControllerRole } from '@/lib/controller-auth/roles'
import { getControllerUser, listControllerUsers, type ControllerUser } from '@/lib/controller-auth/users'
import { activateGrant, audit, getGrant, listGrants, member, revokeOne, type AccessGrant } from '../grants'
import { sweepDevices } from '../dev-credentials/revoke'
import { connectorFor, type ConnectorStatus } from '../connectors'
import { TeamError, type Actor } from '../errors'
import { PROVISIONED_SYSTEMS, ROLE_ACCESS, SYSTEM_LABELS, roleTargets, type ProvisionedSystem } from './matrix'
import { listModes, readModes, type AccessModes, type ModeRow } from './settings'
import { MAX_ATTEMPTS, nextAttemptAt, planSystem, type SystemPlan } from './plan'
import { certificatePlans, type CertPlan } from './certificates'

// The reconcile loop: a member's role decides what they hold in each system; the loop gives what's missing (grants
// before revokes, so a role change never drops an org membership on the way) and takes back what the role no longer
// gives, or everything when the member isn't active. Runs on member changes and every 15 minutes (cron). Per system:
// off = left alone, dry_run = plan only, live = applied. Failed steps retry with backoff (plan.ts).

export type Trigger = 'cron' | 'manual' | 'retry' | 'activated' | 'role_changed' | 'suspended' | 'reactivated' | 'removed' | 'expired' | 'github_login' | 'mode_changed'

export interface ReconcileResult {
  userId: string
  email: string
  systems: SystemPlan[]
  applied: { granted: number; revoked: number; failed: number }
}

export interface AccessOverview {
  modes: ModeRow[]
  connectors: { id: ProvisionedSystem; label: string; configured: boolean; missing: string[] }[]
  matrix: { role: string; label: string; systems: Record<ProvisionedSystem, string[]> }[]
  members: { id: string; email: string; name: string | null; role: string; status: string; owner: boolean; github_login: string | null; systems: SystemPlan[]; certificate: CertPlan | null }[]
}

const statusesOf = (): Record<ProvisionedSystem, ConnectorStatus> => Object.fromEntries(PROVISIONED_SYSTEMS.map(s => [s, connectorFor(s)!.status()])) as Record<ProvisionedSystem, ConnectorStatus>

export function planMember(u: ControllerUser, grants: AccessGrant[], modes: AccessModes, statuses = statusesOf(), opts: { force?: boolean; now?: number } = {}): SystemPlan[] {
  return PROVISIONED_SYSTEMS.map(s => planSystem(u, s, grants, statuses[s], modes[s], opts))
}

// One run per member at a time in this process; the open-grant unique index and the conditional state updates keep
// two pods from doubling a grant.
const running = new Map<string, Promise<unknown>>()
function serialised<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = running.get(key) ?? Promise.resolve()
  const next = prev.catch(() => undefined).then(fn)
  running.set(key, next)
  void next.finally(() => running.get(key) === next && running.delete(key)).catch(() => undefined)
  return next
}

async function recordAttempt(id: string, ok: boolean): Promise<void> {
  if (ok) {
    await query(`UPDATE access_grants SET attempts = 0, last_attempt_at = now(), next_attempt_at = NULL WHERE id = $1`, [id])
    return
  }
  const r = await queryOne<{ attempts: number }>(`SELECT attempts FROM access_grants WHERE id = $1`, [id])
  const attempts = Math.min((r?.attempts ?? 0) + 1, MAX_ATTEMPTS)
  await query(`UPDATE access_grants SET attempts = $2, last_attempt_at = now(), next_attempt_at = $3 WHERE id = $1`, [id, attempts, nextAttemptAt(attempts)])
}

const INVITE_GONE = 'The GitHub invitation expired or was declined. Press Retry to send a new one.'

const why = (u: ControllerUser, trigger: Trigger) => (u.status !== 'active' ? u.status : trigger === 'role_changed' ? 'role changed' : 'not in the role')

async function apply(u: ControllerUser, plan: SystemPlan, actor: Actor | null, trigger: Trigger, req?: Request | null) {
  const out = { granted: 0, revoked: 0, failed: 0, changed: 0 }
  const c = connectorFor(plan.system)!
  const give = async (target: string) => {
    const row = await queryOne<{ id: string }>(
      `INSERT INTO access_grants (user_id, connector, target, state, reason, origin, approved_by, approved_at) VALUES ($1, $2, $3, 'approved', $4, 'role', $5, now())
         ON CONFLICT DO NOTHING RETURNING id::text`,
      [u.id, plan.system, target, `${ROLE_LABELS[u.role]} role`, actor?.userId ?? null]
    )
    if (!row) return
    const g = (await getGrant(row.id))!
    void audit(actor, g, 'grant_provisioned', `${ROLE_LABELS[u.role]} role gives ${c.label} ${target} to ${u.email}`, req, { trigger })
    const ok = await activateGrant(actor, g, u, req)
    await recordAttempt(g.id, ok)
    if (ok) out.granted++
    else out.failed++
  }
  const takeBack = async (id: string, reason: string): Promise<boolean> => {
    const g = await getGrant(id)
    if (!g || g.state === 'revoked') return true
    const ok = (await revokeOne(actor, g, reason, req)).state === 'revoked'
    await recordAttempt(id, ok)
    if (ok) out.revoked++
    else out.failed++
    return ok
  }
  for (const id of plan.replace) {
    const g = await getGrant(id)
    if (g && (await takeBack(id, 'GitHub username changed'))) await give(g.target)
  }
  for (const target of plan.grant) await give(target)
  for (const id of plan.retry) {
    const claimed = await queryOne<{ id: string }>(`UPDATE access_grants SET state = 'approved', error = NULL, updated_at = now() WHERE id = $1 AND state = 'failed' RETURNING id::text`, [id])
    if (!claimed) continue
    const ok = await activateGrant(actor, (await getGrant(id))!, u, req)
    await recordAttempt(id, ok)
    if (ok) out.granted++
    else out.failed++
  }
  for (const id of plan.revoke) await takeBack(id, why(u, trigger))
  for (const id of plan.check) {
    const g = await getGrant(id)
    if (!g || g.state !== 'active' || !c.check) continue
    try {
      const ref = await c.check(member(u), g.target, g.external_ref || {})
      if (!ref) {
        // No automatic re-invite: the member may have declined it.
        await query(`UPDATE access_grants SET state = 'failed', error = $2, attempts = $3, next_attempt_at = NULL, updated_at = now() WHERE id = $1 AND state = 'active'`, [g.id, INVITE_GONE, MAX_ATTEMPTS])
        void audit(actor, g, 'grant_failed', `${u.email} did not accept the ${c.label} ${g.target} invitation`, req, { error: INVITE_GONE })
        out.failed++
      } else if (JSON.stringify(ref) !== JSON.stringify(g.external_ref)) {
        await query(`UPDATE access_grants SET external_ref = $2::jsonb, updated_at = now() WHERE id = $1 AND state = 'active'`, [g.id, JSON.stringify(ref)])
        void audit(actor, g, 'grant_accepted', `${u.email} accepted the ${c.label} ${g.target} invitation`, req)
        out.changed++
      }
    } catch (err) {
      console.warn('[team-access] invitation not checked for', u.email, (err as Error)?.message)
    }
  }
  return out
}

/** Brings one member's access in line with their role. Dry-run systems only report (and audit) the plan. */
export function reconcileMember(userId: string, opts: { trigger: Trigger; actor?: Actor | null; req?: Request | null; force?: boolean; systems?: ProvisionedSystem[] }): Promise<ReconcileResult | null> {
  return serialised(userId, async () => {
    const u = await getControllerUser(userId)
    if (!u) return null
    const [modes, grants] = await Promise.all([readModes(), listGrants({ userId })])
    const statuses = statusesOf()
    const applied = { granted: 0, revoked: 0, failed: 0 }
    let accepted = 0
    const only = (s: ProvisionedSystem) => !opts.systems || opts.systems.includes(s)
    const plans = planMember(u, grants, modes, statuses, { force: opts.force })
    for (const p of plans) {
      const acts = p.grant.length + p.retry.length + p.revoke.length + p.replace.length
      if (!only(p.system) || !(acts || p.check.length)) continue
      if (p.mode === 'live') {
        const r = await apply(u, p, opts.actor ?? null, opts.trigger, opts.req)
        applied.granted += r.granted
        applied.revoked += r.revoked
        applied.failed += r.failed
        accepted += r.changed
      } else if (p.mode === 'dry_run' && opts.trigger !== 'cron' && acts) {
        void controllerAudit({
          actorId: opts.actor?.userId ?? null,
          actorEmail: opts.actor?.email ?? null,
          action: 'access_planned',
          entityType: 'controller_user',
          entityId: u.id,
          summary: `Dry run, ${p.label} for ${u.email}: would give ${p.grant.length + p.retry.length + p.replace.length}, take back ${p.revoke.length + p.replace.length}`,
          metadata: { member_email: u.email, system: p.system, trigger: opts.trigger, grant: p.grant, retry: p.retry, revoke: p.revoke, replace: p.replace },
          request: opts.req ?? null,
        })
      }
    }
    const systems = applied.granted + applied.revoked + applied.failed + accepted ? planMember(u, await listGrants({ userId }), modes, statuses) : plans
    return { userId: u.id, email: u.email, systems, applied }
  })
}

/** After a member change: runs in the background so a slow cloud API never holds the panel; the cron catches misses. */
export function reconcileSoon(userId: string, trigger: Trigger, actor?: Actor | null, req?: Request | null): void {
  void reconcileMember(userId, { trigger, actor: actor ?? null, req: req ?? null }).catch(err => console.error('[team-access] reconcile failed for', userId, trigger, (err as Error)?.message))
}

/** Members who finished onboarding in the last few minutes (the sign-in flow only knows its ticket). */
export function reconcileNewlyActive(): void {
  void queryMany<{ id: string }>(`SELECT id::text FROM controller_users WHERE status = 'active' AND onboarded_at > now() - interval '5 minutes'`)
    .then(rows => (rows || []).forEach(r => reconcileSoon(r.id, 'activated')))
    .catch(err => console.error('[team-access] reconcile after onboarding failed', (err as Error)?.message))
}

/** Everyone: active members, and anyone else still holding (or failing to lose) a grant. */
export async function reconcileAll(trigger: Trigger, actor?: Actor | null, req?: Request | null): Promise<{ members: number; granted: number; revoked: number; failed: number; planned: number }> {
  // Signed-in terminals of anyone no longer active (whatever the connector modes).
  await sweepDevices().catch(err => console.error('[team-access] terminal sweep failed', (err as Error)?.message))
  const [users, grants] = await Promise.all([listControllerUsers(), listGrants()])
  const holding = new Set(grants.filter(g => g.state !== 'revoked').map(g => g.user_id))
  const sum = { members: 0, granted: 0, revoked: 0, failed: 0, planned: 0 }
  for (const u of users) {
    if (u.status !== 'active' && !holding.has(u.id)) continue
    const r = await reconcileMember(u.id, { trigger, actor: actor ?? null, req: req ?? null })
    if (!r) continue
    sum.members++
    sum.granted += r.applied.granted
    sum.revoked += r.applied.revoked
    sum.failed += r.applied.failed
    sum.planned += r.systems.filter(s => s.state === 'planned').length
  }
  return sum
}

/** Retry a failed grant the loop gave up on (or one waiting for its backoff), now. */
export async function retryGrant(actor: Actor, id: string, req?: Request | null): Promise<ReconcileResult | null> {
  if (!hasControllerScope(actor, 'team:write')) throw new TeamError(403, 'Your role can’t change access.')
  const g = await getGrant(id)
  if (!g) throw new TeamError(404, 'Grant not found.')
  if (g.state !== 'failed') throw new TeamError(409, `This grant is ${g.state}.`)
  if (!(PROVISIONED_SYSTEMS as readonly string[]).includes(g.connector)) throw new TeamError(409, 'Retry this grant from Cloud access.')
  await query(`UPDATE access_grants SET attempts = 0, next_attempt_at = now(), updated_at = now() WHERE id = $1 AND state = 'failed'`, [g.id])
  void controllerAudit({ actorId: actor.userId, actorEmail: actor.email, action: 'grant_retry', entityType: 'access_grant', entityId: g.id, summary: `Retry ${g.connector} ${g.target} for ${g.user_email}`, metadata: { member_id: g.user_id }, request: req ?? null })
  return reconcileMember(g.user_id, { trigger: 'retry', actor, req, force: true, systems: [g.connector as ProvisionedSystem] })
}

export async function accessOverview(): Promise<AccessOverview> {
  const [modeRows, users, grants] = await Promise.all([listModes(), listControllerUsers(), listGrants()])
  const modes = Object.fromEntries(modeRows.map(r => [r.system, r.mode])) as AccessModes
  const statuses = statusesOf()
  const byUser = new Map<string, AccessGrant[]>()
  for (const g of grants) byUser.set(g.user_id, [...(byUser.get(g.user_id) ?? []), g])
  const shown = users.filter(u => u.status !== 'removed' || (byUser.get(u.id) ?? []).some(g => g.state !== 'revoked'))
  const certs = await certificatePlans(shown).catch(err => {
    console.warn('[team-access] certificate states unavailable', (err as Error)?.message)
    return new Map<string, CertPlan>()
  })
  return {
    modes: modeRows,
    connectors: PROVISIONED_SYSTEMS.map(s => ({ id: s, label: SYSTEM_LABELS[s], configured: statuses[s].configured, missing: statuses[s].missing })),
    matrix: Object.keys(ROLE_ACCESS)
      .filter(isControllerRole)
      .map(role => ({ role, label: ROLE_LABELS[role], systems: Object.fromEntries(PROVISIONED_SYSTEMS.map(s => [s, roleTargets(role, s).targets])) as Record<ProvisionedSystem, string[]> })),
    members: shown.map(u => ({
      id: u.id,
      email: u.email,
      name: u.name,
      role: u.role,
      status: u.status,
      owner: u.owner,
      github_login: u.github_login,
      systems: planMember(u, byUser.get(u.id) ?? [], modes, statuses),
      certificate: certs.get(u.id) ?? null,
    })),
  }
}
