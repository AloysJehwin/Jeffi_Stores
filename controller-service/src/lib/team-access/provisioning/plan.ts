import { isControllerRole } from '@/lib/controller-auth/roles'
import type { AccessGrant } from '../grants'
import type { ConnectorStatus } from '../connectors/types'
import { roleTargets, SYSTEM_LABELS, type ProvisionedSystem } from './matrix'
import type { AccessMode } from './settings'

// Pure: what one member should hold in one system (their role's access) against what they hold (access_grants), and
// what the loop would do about it. No calls, so the Access panel can show it for everyone on every load.

const MIN = 60_000
/** Waits before the 1st..5th retry of a failed role grant; after the last one it waits for someone to press Retry. */
export const RETRY_BACKOFF_MS = [5 * MIN, 15 * MIN, 60 * MIN, 240 * MIN, 720 * MIN]
export const MAX_ATTEMPTS = RETRY_BACKOFF_MS.length

export function nextAttemptAt(attempts: number, now = Date.now()): string | null {
  return attempts >= MAX_ATTEMPTS ? null : new Date(now + RETRY_BACKOFF_MS[Math.max(0, attempts - 1)]).toISOString()
}

export interface PlanMember {
  id: string
  email: string
  role: string
  status: string
  owner: boolean
  github_login: string | null
}

export type SystemState = 'skipped' | 'off' | 'failed' | 'planned' | 'pending' | 'blocked' | 'granted' | 'revoked' | 'none'

export type ItemStatus = 'granted' | 'invited' | 'pending' | 'failed' | 'waiting' | 'to_grant' | 'to_retry' | 'to_replace' | 'to_revoke' | 'blocked' | 'extra'

export const NO_GITHUB_LOGIN = 'No GitHub username on their profile.'

/** A GitHub grant the member has to accept before it gives them anything. */
export const isInvited = (ref: Record<string, unknown> | null | undefined) => ref?.state === 'pending' || typeof ref?.invitationId === 'number'
const inviteHint = (ref: Record<string, unknown>) =>
  typeof ref.repo === 'string' ? `They accept the invitation at github.com/${ref.repo}/invitations.` : 'They accept the organisation invitation GitHub emailed them.'

export interface PlanItem {
  target: string
  status: ItemStatus
  grantId: string | null
  origin: 'manual' | 'role' | null
  error: string | null
  reason: string | null
  attempts: number
  nextAttemptAt: string | null
}

export interface SystemPlan {
  system: ProvisionedSystem
  label: string
  mode: AccessMode
  state: SystemState
  error: string | null
  desired: string[]
  /** Targets to give: new grant rows. */
  grant: string[]
  /** Failed role grants (ids) to try again now. */
  retry: string[]
  /** Grants (ids) to take back. */
  revoke: string[]
  /** GitHub grants (ids) made for an old username: taken back, then given to the current one. */
  replace: string[]
  /** Invitations (grant ids) to re-read: accepted, still open or gone. */
  check: string[]
  items: PlanItem[]
}

const OPEN = ['requested', 'approved', 'active', 'revoking']
const loginOf = (g: AccessGrant) => (typeof g.external_ref?.login === 'string' ? g.external_ref.login : null)
const PENDING = ['requested', 'approved', 'revoking']

/** A failed grant is retried when its backoff is over, or at once when it failed outside the loop (attempts 0). */
function due(g: AccessGrant, now: number, force: boolean): boolean {
  if (force) return true
  if (g.next_attempt_at) return new Date(g.next_attempt_at).getTime() <= now
  return !(g.attempts > 0)
}

const item = (target: string, status: ItemStatus, g?: AccessGrant | null, reason?: string | null): PlanItem => ({
  target,
  status,
  grantId: g?.id ?? null,
  origin: g?.origin ?? null,
  error: g?.state === 'failed' ? g.error : null,
  reason: reason ?? null,
  attempts: g?.attempts ?? 0,
  nextAttemptAt: g?.next_attempt_at ?? null,
})

export function planSystem(m: PlanMember, system: ProvisionedSystem, grants: AccessGrant[], status: ConnectorStatus, mode: AccessMode, opts: { now?: number; force?: boolean } = {}): SystemPlan {
  const now = opts.now ?? Date.now()
  const force = !!opts.force
  const mine = grants.filter(g => g.connector === system)
  const base = { system, label: SYSTEM_LABELS[system], mode, error: null, desired: [] as string[], grant: [] as string[], retry: [] as string[], revoke: [] as string[], replace: [] as string[], check: [] as string[], items: [] as PlanItem[] }
  // The founder's own accounts: never touched by the automation.
  if (m.owner) return { ...base, state: 'skipped', items: mine.filter(g => OPEN.includes(g.state)).map(g => item(g.target, 'extra', g)) }

  const eligible = m.status === 'active' && isControllerRole(m.role)
  const { targets, unresolved } = eligible ? roleTargets(m.role as never, system) : { targets: [], unresolved: [] }
  const allowed = new Set(status.targets.map(t => t.id))
  const items: PlanItem[] = unresolved.map(t => item(t, 'blocked', null, 'TEAM_GITHUB_ROOT_REPO and its app are not set.'))
  const grant: string[] = []
  const retry: string[] = []
  const revoke: string[] = []
  const replace: string[] = []
  const check: string[] = []
  const gh = (m.github_login || '').toLowerCase()

  for (const t of targets) {
    const open = mine.find(g => g.target === t && OPEN.includes(g.state))
    const was = open && system === 'github' && open.origin === 'role' && open.state === 'active' ? loginOf(open) : null
    if (open && was && was.toLowerCase() !== gh) {
      if (gh && status.configured && allowed.has(t)) {
        replace.push(open.id)
        items.push(item(t, 'to_replace', open, `GitHub username changed from ${was}.`))
      } else {
        revoke.push(open.id)
        items.push(item(t, 'to_revoke', open, gh ? null : NO_GITHUB_LOGIN))
      }
      continue
    }
    if (open) {
      if (system === 'github' && open.state === 'active' && isInvited(open.external_ref)) {
        if (open.origin === 'role') check.push(open.id)
        items.push(item(t, 'invited', open, inviteHint(open.external_ref)))
      } else items.push(item(t, open.state === 'active' ? 'granted' : 'pending', open))
      continue
    }
    const failed = mine.find(g => g.target === t && g.state === 'failed' && g.origin === 'role')
    if (failed) {
      // A failed grant still holding an old username's access: that is taken back first, not overwritten.
      const old = system === 'github' && failed.activated_at ? loginOf(failed) : null
      if (!due(failed, now, force)) items.push(item(t, 'waiting', failed, failed.next_attempt_at ? null : 'Retries used up: press Retry.'))
      else if (old && old.toLowerCase() !== gh) {
        if (gh && status.configured && allowed.has(t)) {
          replace.push(failed.id)
          items.push(item(t, 'to_replace', failed, `GitHub username changed from ${old}.`))
        } else {
          revoke.push(failed.id)
          items.push(item(t, 'to_revoke', failed, gh ? null : NO_GITHUB_LOGIN))
        }
      } else {
        retry.push(failed.id)
        items.push(item(t, 'to_retry', failed))
      }
      continue
    }
    let reason: string | null = null
    if (!status.configured) reason = `${SYSTEM_LABELS[system]} is not configured yet.`
    else if (!allowed.has(t)) reason = `Not on the ${SYSTEM_LABELS[system]} allowlist.`
    else if (system === 'github' && !m.github_login) reason = NO_GITHUB_LOGIN
    if (reason) items.push(item(t, 'blocked', null, reason))
    else {
      grant.push(t)
      items.push(item(t, 'to_grant'))
    }
  }

  // Grants to take back: role grants the role no longer gives; for a member who isn't active, every grant.
  for (const g of mine) {
    if (targets.includes(g.target) && eligible) continue
    if (eligible && g.origin !== 'role') {
      if (OPEN.includes(g.state) || g.state === 'failed') items.push(item(g.target, 'extra', g))
      continue
    }
    const given = g.state === 'active' || g.state === 'revoking' || (g.state === 'failed' && !!g.activated_at)
    if (OPEN.includes(g.state) || (g.state === 'failed' && given)) {
      if (g.state === 'failed' && !due(g, now, force)) {
        items.push(item(g.target, 'waiting', g, g.next_attempt_at ? null : 'Retries used up: press Retry.'))
        continue
      }
      revoke.push(g.id)
      items.push(item(g.target, 'to_revoke', g))
    } else if (g.state === 'failed') {
      // Never given: withdrawing it is bookkeeping only.
      revoke.push(g.id)
      items.push(item(g.target, 'to_revoke', g))
    }
  }

  const relevant = mine.filter(g => g.origin === 'role' || !eligible)
  const failed = relevant.filter(g => g.state === 'failed')
  const acts = grant.length + retry.length + revoke.length + replace.length > 0
  let state: SystemState
  if (mode === 'off') state = 'off'
  else if (failed.length) state = 'failed'
  else if (acts && mode === 'dry_run') state = 'planned'
  else if (acts || check.length || relevant.some(g => PENDING.includes(g.state))) state = 'pending'
  else if (items.some(i => i.status === 'blocked')) state = 'blocked'
  else if (targets.length && targets.every(t => mine.some(g => g.target === t && g.state === 'active'))) state = 'granted'
  else if (relevant.some(g => g.state === 'revoked')) state = 'revoked'
  else state = 'none'
  return { ...base, state, error: failed[0]?.error ?? null, desired: targets, grant, retry, revoke, replace, check, items }
}
