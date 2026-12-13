import { query, queryMany, queryOne } from '@/lib/shared/db'
import { controllerAudit } from '@/lib/controller-auth/audit'
import {
  CONTROLLER_ROLES,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  ROLE_RANK,
  ROLE_SCOPES,
  canEditRoles,
  isControllerRole,
  lockedScopes,
  normalizeScopes,
  presetScopes,
  sameScopes,
  scopeLabel,
  type ControllerRole,
  type ControllerScope,
  type RolePresets,
} from '@/lib/controller-auth/roles'
import { TeamError, type Actor } from './errors'

// Role presets: what each controller role may do. Only administrators edit them; a role without a stored preset uses
// the built-in one, and storing the built-in set deletes the row. The administrator role always keeps Team & access.
// Members without custom scopes follow the change on their next request (sessions read the preset live). Audited.

export interface RoleView {
  role: ControllerRole
  label: string
  description: string
  rank: number
  scopes: ControllerScope[]
  builtIn: ControllerScope[]
  /** Differs from the built-in preset. */
  edited: boolean
  /** Scopes this role always keeps. */
  locked: ControllerScope[]
  updatedAt: string | null
  updatedBy: string | null
  /** Members holding the role (not removed). */
  members: number
}

export interface RolesOverview {
  canEdit: boolean
  roles: RoleView[]
}

type Row = { role: string; scopes: unknown; updated_at: string | null; updated_by_email: string | null }

/** The stored presets by role, for code that needs a role other than the member's own. */
export async function loadRolePresets(): Promise<RolePresets> {
  const rows = (await queryMany<{ role: string; scopes: unknown }>(`SELECT role, scopes FROM controller_role_scopes`)) || []
  const out: RolePresets = {}
  for (const r of rows) if (isControllerRole(r.role) && Array.isArray(r.scopes)) out[r.role] = r.scopes as string[]
  return out
}

export async function listRoles(actor: Actor): Promise<RolesOverview> {
  const [stored, counts] = await Promise.all([
    queryMany<Row>(`SELECT r.role, r.scopes, r.updated_at, u.email AS updated_by_email FROM controller_role_scopes r LEFT JOIN controller_users u ON u.id = r.updated_by`),
    queryMany<{ role: string; n: number | string }>(`SELECT role, count(*)::int AS n FROM controller_users WHERE status <> 'removed' GROUP BY role`),
  ])
  const by = new Map((stored || []).map(r => [r.role, r]))
  const n = new Map((counts || []).map(c => [c.role, Number(c.n) || 0]))
  return {
    canEdit: canEditRoles(actor),
    roles: CONTROLLER_ROLES.map(role => {
      const r = by.get(role)
      const scopes = [...presetScopes(role, r?.scopes)]
      return {
        role,
        label: ROLE_LABELS[role],
        description: ROLE_DESCRIPTIONS[role],
        rank: ROLE_RANK[role],
        scopes,
        builtIn: [...ROLE_SCOPES[role]],
        edited: !sameScopes(scopes, ROLE_SCOPES[role]),
        locked: [...lockedScopes(role)],
        updatedAt: r?.updated_at ? new Date(r.updated_at).toISOString() : null,
        updatedBy: r?.updated_by_email ?? null,
        members: n.get(role) ?? 0,
      }
    }),
  }
}

/** Set a role's preset (catalog scopes) or put it back to the built-in one (null). Administrators only. */
export async function setRoleScopes(actor: Actor, raw: string, input: unknown, req?: Request | null): Promise<RolesOverview> {
  if (!canEditRoles(actor)) throw new TeamError(403, 'Only an administrator can edit roles.')
  if (!isControllerRole(raw)) throw new TeamError(404, 'Role not found.')
  const role = raw
  let next: ControllerScope[]
  if (input === null) next = [...ROLE_SCOPES[role]]
  else {
    const n = normalizeScopes(input, true)
    if (!n) throw new TeamError(400, 'Pick scopes from the list.')
    const missing = lockedScopes(role).filter(x => !n.includes(x))
    if (missing.length) {
      const why = missing.some(x => x.startsWith('team:')) ? 'so the team and its roles can still be managed' : 'so every member can use the Team hub'
      throw new TeamError(400, `The ${ROLE_LABELS[role]} role always keeps ${missing.map(scopeLabel).join(' and ')}, ${why}.`)
    }
    next = n
  }
  const current = (await queryOne<{ scopes: unknown }>(`SELECT scopes FROM controller_role_scopes WHERE role = $1`, [role]))?.scopes
  const before = [...presetScopes(role, current)]
  const builtIn = sameScopes(next, ROLE_SCOPES[role])
  if (sameScopes(before, next) && (current == null) === builtIn) return listRoles(actor)
  if (builtIn) await query(`DELETE FROM controller_role_scopes WHERE role = $1`, [role])
  else
    await query(
      `INSERT INTO controller_role_scopes (role, scopes, updated_by, updated_at) VALUES ($1, $2::jsonb, $3, now())
       ON CONFLICT (role) DO UPDATE SET scopes = EXCLUDED.scopes, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [role, JSON.stringify(next), actor.userId]
    )
  const added = next.filter(x => !before.includes(x))
  const removed = before.filter(x => !next.includes(x))
  const parts = [added.length && `added ${added.map(scopeLabel).join(', ')}`, removed.length && `removed ${removed.map(scopeLabel).join(', ')}`].filter(Boolean)
  void controllerAudit({
    actorId: actor.userId,
    actorEmail: actor.email,
    action: builtIn ? 'role_reset' : 'role_updated',
    entityType: 'controller_role',
    entityId: role,
    summary: builtIn ? `Reset the ${ROLE_LABELS[role]} role to its built-in scopes${parts.length ? ` (${parts.join('; ')})` : ''}` : `Changed the ${ROLE_LABELS[role]} role: ${parts.join('; ')}`,
    metadata: { role, before, after: next, added, removed, built_in: builtIn },
    request: req ?? null,
  })
  return listRoles(actor)
}
