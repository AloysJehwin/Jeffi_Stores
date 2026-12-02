import { query, queryMany } from '@/lib/shared/db'
import { controllerAudit } from '@/lib/controller-auth/audit'
import { hasControllerScope } from '@/lib/controller-auth/roles'
import { connectorFor } from '../connectors'
import { TeamError, type Actor } from '../errors'
import { PROVISIONED_SYSTEMS, SYSTEM_LABELS } from './matrix'

// Per system: off (the loop leaves it alone), dry_run (the plan is shown, nothing changes), live (the plan runs).
// `certificate` is the controller certificates' rotation sweep (provisioning/certificates.ts). No row = dry_run. Only
// an administrator changes a mode, behind the step-up.

export const ACCESS_MODES = ['off', 'dry_run', 'live'] as const
export type AccessMode = (typeof ACCESS_MODES)[number]
export const MODE_SYSTEMS = [...PROVISIONED_SYSTEMS, 'certificate'] as const
export type ModeSystem = (typeof MODE_SYSTEMS)[number]
export type AccessModes = Record<ModeSystem, AccessMode>
const MODE_LABELS: Record<ModeSystem, string> = { ...SYSTEM_LABELS, certificate: 'Certificates' }

export interface ModeRow {
  system: ModeSystem
  mode: AccessMode
  updated_by_email: string | null
  updated_at: string | null
}

const isSystem = (v: unknown): v is ModeSystem => typeof v === 'string' && (MODE_SYSTEMS as readonly string[]).includes(v)
const isMode = (v: unknown): v is AccessMode => typeof v === 'string' && (ACCESS_MODES as readonly string[]).includes(v)

export async function listModes(): Promise<ModeRow[]> {
  const rows =
    (await queryMany<{ system: string; mode: string; updated_by_email: string | null; updated_at: string }>(
      `SELECT s.system, s.mode, u.email AS updated_by_email, s.updated_at FROM team_access_settings s LEFT JOIN controller_users u ON u.id = s.updated_by`
    )) || []
  return MODE_SYSTEMS.map(system => {
    const r = rows.find(x => x.system === system)
    return { system, mode: r && isMode(r.mode) ? r.mode : 'dry_run', updated_by_email: r?.updated_by_email ?? null, updated_at: r?.updated_at ?? null }
  })
}

export async function readModes(): Promise<AccessModes> {
  const rows = await listModes()
  return Object.fromEntries(rows.map(r => [r.system, r.mode])) as AccessModes
}

export async function setMode(actor: Actor, systemRaw: unknown, modeRaw: unknown, req?: Request | null): Promise<ModeRow[]> {
  if (!hasControllerScope(actor, 'access:approve')) throw new TeamError(403, 'Only an administrator changes how access is given.')
  if (!isSystem(systemRaw)) throw new TeamError(400, 'Pick GitHub, Azure, AWS or Certificates.')
  if (!isMode(modeRaw)) throw new TeamError(400, 'Pick off, dry run or live.')
  const system = systemRaw
  const mode = modeRaw
  if (mode === 'live' && system !== 'certificate' && !connectorFor(system)!.status().configured) throw new TeamError(409, `${MODE_LABELS[system]} is not configured yet. See Connectors.`)
  const before = (await readModes())[system]
  if (before === mode) return listModes()
  await query(
    `INSERT INTO team_access_settings (system, mode, updated_by, updated_at) VALUES ($1, $2, $3, now())
       ON CONFLICT (system) DO UPDATE SET mode = EXCLUDED.mode, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [system, mode, actor.userId]
  )
  void controllerAudit({
    actorId: actor.userId,
    actorEmail: actor.email,
    action: 'access_mode_changed',
    entityType: 'access_system',
    entityId: system,
    summary: `${MODE_LABELS[system]}: ${before.replace('_', ' ')} → ${mode.replace('_', ' ')}`,
    metadata: { before, after: mode },
    request: req ?? null,
  })
  return listModes()
}
