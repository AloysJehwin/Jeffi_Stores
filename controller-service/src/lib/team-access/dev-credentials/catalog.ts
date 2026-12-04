import { query, queryMany, queryOne } from '@/lib/shared/db'
import { controllerAudit } from '@/lib/controller-auth/audit'
import { hasControllerScope, type ControllerRole, type ScopeHolder } from '@/lib/controller-auth/roles'
import { TeamError, type Actor } from '../errors'
import { DEV_SETS, DEV_SET_NAMES, devSecretId, isDevSet, mayReceive, nameProblem, parseRoles, rolesOf, type DevSet } from './sets'
import { readSecret, removeSecret, writeSecret } from './vaults'

// The credential names, who gets them, and the bundle a signed-in terminal receives. Values only ever pass from the
// secret stores to the terminal (or from the add form to the stores); no query, log or response to a browser holds one.

const MAX_VALUE = 8192
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/
const NAMES_TTL_MS = 60_000

type Holder = Exclude<ScopeHolder, string>

interface Row {
  set_name: DevSet
  name: string
  brokered: boolean
  roles: unknown
  updated_by_email: string | null
  updated_at: string | null
}

const rows = () =>
  queryMany<Row>(
    `SELECT c.set_name, c.name, c.brokered, c.roles, u.email AS updated_by_email, c.updated_at
       FROM team_dev_credentials c LEFT JOIN controller_users u ON u.id = c.updated_by`
  )

const row = (set: DevSet, name: string) => queryOne<Row>(`SELECT set_name, name, brokered, roles, NULL AS updated_by_email, updated_at FROM team_dev_credentials WHERE set_name = $1 AND name = $2`, [set, name])

/** The values of a set's own secret ({} when there is none). */
async function sourceValues(set: DevSet): Promise<Record<string, string>> {
  const id = DEV_SETS[set].source
  const raw = await readSecret(id)
  let parsed: unknown = {}
  try {
    parsed = JSON.parse(raw || '{}')
  } catch {
    throw new TeamError(502, `${id} is not valid JSON.`)
  }
  const values = Object.fromEntries(Object.entries(parsed as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string' && ENV_NAME.test(e[0])))
  nameCache.set(set, { names: Object.keys(values), at: Date.now() })
  return values
}

// Names only: listing never needs to hold a value.
const nameCache = new Map<DevSet, { names: string[]; at: number }>()
export const forgetSourceNames = () => nameCache.clear()

async function sourceNames(set: DevSet): Promise<string[]> {
  const hit = nameCache.get(set)
  if (hit && Date.now() - hit.at < NAMES_TTL_MS) return hit.names
  return Object.keys(await sourceValues(set))
}

export interface CredentialEntry {
  name: string
  /** platform: from the set's own secret; added: added here; override: added here over a platform value. */
  origin: 'platform' | 'added' | 'override'
  roles: ControllerRole[]
  updatedBy: string | null
  updatedAt: string | null
  lastUsedBy: string | null
  lastUsedAt: string | null
  lastMachine: string | null
}

export interface CredentialSet {
  set: DevSet
  label: string
  /** Why the platform names could not be read, if they couldn't. */
  error: string | null
  credentials: CredentialEntry[]
}

export async function listCatalog(): Promise<CredentialSet[]> {
  const known = await rows()
  const uses = await queryMany<{ set_name: string; name: string; email: string | null; last_machine: string | null; last_used_at: string }>(
    `SELECT s.set_name, s.name, u.email, s.last_machine, s.last_used_at FROM team_dev_credential_use s LEFT JOIN controller_users u ON u.id = s.last_user_id`
  )
  return Promise.all(
    DEV_SET_NAMES.map(async (set) => {
      let platform: string[] = []
      let error: string | null = null
      try {
        platform = await sourceNames(set)
      } catch (e) {
        error = (e as Error).message
      }
      const mine = known.filter((r) => r.set_name === set)
      const names = [...new Set([...platform, ...mine.filter((r) => r.brokered).map((r) => r.name)])].sort()
      const credentials = names.map((name): CredentialEntry => {
        const r = mine.find((x) => x.name === name)
        const u = uses.find((x) => x.set_name === set && x.name === name)
        return {
          name,
          origin: !r?.brokered ? 'platform' : platform.includes(name) ? 'override' : 'added',
          roles: rolesOf(r?.roles),
          updatedBy: r?.updated_by_email ?? null,
          updatedAt: r?.updated_at ? new Date(r.updated_at).toISOString() : null,
          lastUsedBy: u?.email ?? null,
          lastUsedAt: u?.last_used_at ? new Date(u.last_used_at).toISOString() : null,
          lastMachine: u?.last_machine ?? null,
        }
      })
      return { set, label: DEV_SETS[set].label, error, credentials }
    })
  )
}

/** The names this member's terminal would receive, per set (sets with none are left out). */
export async function namesFor(member: Holder): Promise<{ set: DevSet; names: string[] }[]> {
  return (await listCatalog())
    .map((s) => ({ set: s.set, names: s.credentials.filter((c) => mayReceive(member, c.roles)).map((c) => c.name) }))
    .filter((s) => s.names.length)
}

export interface Bundle {
  sets: Partial<Record<DevSet, Record<string, string>>>
  /** Names the member should get that no store returned, and sets whose secret could not be read. */
  warnings: string[]
}

/** The values for a signed-in terminal. Audited before anything is returned: no audit entry, no bundle. */
export async function bundle(
  member: Holder & { userId: string; email: string },
  wanted: readonly DevSet[],
  device: { tokenId: string; machine: string; ip: string | null; userAgent: string | null }
): Promise<Bundle> {
  const known = await rows()
  const out: Bundle = { sets: {}, warnings: [] }
  for (const set of wanted) {
    let source: Record<string, string> = {}
    try {
      source = await sourceValues(set)
    } catch (e) {
      out.warnings.push((e as Error).message)
    }
    const mine = new Map(known.filter((r) => r.set_name === set).map((r) => [r.name, r]))
    const names = [...new Set([...Object.keys(source), ...[...mine.values()].filter((r) => r.brokered).map((r) => r.name)])]
    const entries = await Promise.all(
      names
        .filter((name) => mayReceive(member, rolesOf(mine.get(name)?.roles)))
        .map(async (name) => {
          if (!mine.get(name)?.brokered) return [name, source[name]] as const
          const value = await readSecret(devSecretId(set, name)).catch(() => null)
          if (value === null) out.warnings.push(`${name} (${set}) could not be read.`)
          return [name, value] as const
        })
    )
    const values = Object.fromEntries(entries.filter((e): e is readonly [string, string] => typeof e[1] === 'string'))
    if (Object.keys(values).length) out.sets[set] = values
  }

  const names = Object.fromEntries(Object.entries(out.sets).map(([set, v]) => [set, Object.keys(v).sort()]))
  const count = Object.values(names).reduce((n, v) => n + v.length, 0)
  await query(
    `INSERT INTO controller_audit_log (actor_id, actor_email, action, entity_type, entity_id, summary, metadata, ip_address, user_agent)
     VALUES ($1, $2, 'dev_bundle_fetched', 'dev_device', $3, $4, $5::jsonb, $6, $7)`,
    [member.userId, member.email, device.tokenId, `Fetched ${count} dev credential${count === 1 ? '' : 's'} on ${device.machine}`.slice(0, 500), JSON.stringify({ machine: device.machine, names }), device.ip, device.userAgent]
  )
  for (const [set, list] of Object.entries(names)) {
    await query(
      `INSERT INTO team_dev_credential_use (set_name, name, last_user_id, last_machine, last_used_at)
       SELECT $1, n, $3, $4, now() FROM unnest($2::text[]) AS n
       ON CONFLICT (set_name, name) DO UPDATE SET last_user_id = EXCLUDED.last_user_id, last_machine = EXCLUDED.last_machine, last_used_at = now()`,
      [set, list, member.userId, device.machine]
    )
  }
  return out
}

function target(set: unknown, name: unknown): { set: DevSet; name: string } {
  if (!isDevSet(set)) throw new TeamError(400, 'Unknown credential set.')
  const problem = nameProblem(name)
  if (problem) throw new TeamError(400, problem)
  return { set, name: name as string }
}

const mayChange = (actor: Actor, roles: unknown) => hasControllerScope(actor, 'team:write') || (rolesOf(roles) as string[]).includes(actor.role)

/** Adds a credential or replaces its value (write-only: nothing ever reads it back to the browser). */
export async function saveCredential(actor: Actor, input: { set?: unknown; name?: unknown; value?: unknown; roles?: unknown }, req?: Pick<Request, 'headers'> | null) {
  if (!hasControllerScope(actor, 'devcreds:write')) throw new TeamError(403, 'Your controller role does not include this.')
  const { set, name } = target(input.set, input.name)
  const value = input.value
  if (typeof value !== 'string' || !value || value.length > MAX_VALUE || value.includes('\0')) throw new TeamError(400, `Enter a value of up to ${MAX_VALUE} characters.`)
  const manager = hasControllerScope(actor, 'team:write')
  const roles = input.roles === undefined || input.roles === null ? null : parseRoles(input.roles)
  if (roles && !manager) throw new TeamError(403, 'Choosing who gets a credential needs Team & access write.')
  const current = await row(set, name)
  const inPlatform = (await sourceNames(set)).includes(name)
  if (inPlatform && !manager) throw new TeamError(403, `${name} comes from the platform’s dev secret; replacing it needs Team & access write.`)
  if (current && !mayChange(actor, current.roles)) throw new TeamError(403, 'Your role does not receive this credential, so you can’t change it.')

  await writeSecret(devSecretId(set, name), value)
  await query(
    `INSERT INTO team_dev_credentials (set_name, name, brokered, roles, created_by, updated_by) VALUES ($1, $2, true, $3::jsonb, $4, $4)
     ON CONFLICT (set_name, name) DO UPDATE SET brokered = true, roles = COALESCE(EXCLUDED.roles, team_dev_credentials.roles), updated_by = $4, updated_at = now()`,
    [set, name, roles ? JSON.stringify(roles) : null, actor.userId]
  )
  const added = !current?.brokered
  await controllerAudit({
    actorId: actor.userId,
    actorEmail: actor.email,
    action: added ? 'dev_credential_added' : 'dev_credential_rotated',
    entityType: 'dev_credential',
    entityId: `${set}/${name}`,
    summary: `${added ? 'Added' : 'Rotated'} dev credential ${name} (${set})`,
    metadata: { set, name, ...(roles ? { roles } : {}) },
    request: req,
  })
  return { set, name, added }
}

/** Removes a credential added here; a platform value of the same name applies again. */
export async function deleteCredential(actor: Actor, rawSet: unknown, rawName: unknown, req?: Pick<Request, 'headers'> | null) {
  if (!hasControllerScope(actor, 'devcreds:write')) throw new TeamError(403, 'Your controller role does not include this.')
  const { set, name } = target(rawSet, rawName)
  const current = await row(set, name)
  if (!current?.brokered) throw new TeamError(404, 'Only a credential added here can be deleted.')
  if (!mayChange(actor, current.roles)) throw new TeamError(403, 'Your role does not receive this credential, so you can’t delete it.')
  const inPlatform = (await sourceNames(set)).includes(name)
  await removeSecret(devSecretId(set, name))
  if (inPlatform) await query(`UPDATE team_dev_credentials SET brokered = false, updated_by = $3, updated_at = now() WHERE set_name = $1 AND name = $2`, [set, name, actor.userId])
  else {
    await query(`DELETE FROM team_dev_credentials WHERE set_name = $1 AND name = $2`, [set, name])
    await query(`DELETE FROM team_dev_credential_use WHERE set_name = $1 AND name = $2`, [set, name])
  }
  await controllerAudit({
    actorId: actor.userId,
    actorEmail: actor.email,
    action: 'dev_credential_deleted',
    entityType: 'dev_credential',
    entityId: `${set}/${name}`,
    summary: `Deleted dev credential ${name} (${set})`,
    metadata: { set, name },
    request: req,
  })
  return { set, name }
}

/** Which roles receive a name (platform or added). */
export async function setCredentialRoles(actor: Actor, input: { set?: unknown; name?: unknown; roles?: unknown }, req?: Pick<Request, 'headers'> | null) {
  if (!hasControllerScope(actor, 'team:write')) throw new TeamError(403, 'Choosing who gets a credential needs Team & access write.')
  const { set, name } = target(input.set, input.name)
  const roles = parseRoles(input.roles)
  if (!(await row(set, name))?.brokered && !(await sourceNames(set)).includes(name)) throw new TeamError(404, 'No such credential.')
  await query(
    `INSERT INTO team_dev_credentials (set_name, name, brokered, roles, created_by, updated_by) VALUES ($1, $2, false, $3::jsonb, $4, $4)
     ON CONFLICT (set_name, name) DO UPDATE SET roles = EXCLUDED.roles, updated_by = $4, updated_at = now()`,
    [set, name, JSON.stringify(roles), actor.userId]
  )
  await controllerAudit({
    actorId: actor.userId,
    actorEmail: actor.email,
    action: 'dev_credential_roles',
    entityType: 'dev_credential',
    entityId: `${set}/${name}`,
    summary: `Changed who receives dev credential ${name} (${set})`,
    metadata: { set, name, roles },
    request: req,
  })
  return { set, name, roles }
}
