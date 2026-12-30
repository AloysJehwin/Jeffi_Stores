import type { ControllerRole } from '@/lib/controller-auth/roles'
import { githubRootRepo, githubTeams } from '../connectors/github'
import { listEnv } from '../connectors/types'

// What each controller role gets in each system (infra/docs/plans/TEAM_ACCESS_PROVISIONING_PLAN.md). Targets use the
// connectors' own ids; a target must also be on that connector's allowlist, so nothing here can grant beyond it.
// Never here: owner/admin roles, Key Vault secrets, AdministratorAccess, the maintainers team (one-off grants only).

export const PROVISIONED_SYSTEMS = ['github', 'azure', 'aws'] as const
export type ProvisionedSystem = (typeof PROVISIONED_SYSTEMS)[number]

export const SYSTEM_LABELS: Record<ProvisionedSystem, string> = { github: 'GitHub', azure: 'Azure', aws: 'AWS' }

/** Stands for `repo:<TEAM_GITHUB_ROOT_REPO>`. */
export const ROOT_REPO = '@root-repo'

const DEV_AZURE = ['Reader@jeffi-prod-cin', 'Monitoring Reader@jeffi-prod-cin']

export const ROLE_ACCESS: Record<ControllerRole, Record<ProvisionedSystem, readonly string[]>> = {
  administrator: { github: ['developers', ROOT_REPO], azure: DEV_AZURE, aws: ['jeffi-ops'] },
  manager: { github: ['developers', ROOT_REPO], azure: ['Reader@jeffi-prod-cin'], aws: ['jeffi-readonly'] },
  developer: { github: ['developers', ROOT_REPO], azure: DEV_AZURE, aws: ['jeffi-developers', 'jeffi-readonly'] },
  finance: { github: ['contributors'], azure: [], aws: [] },
  support: { github: ['contributors'], azure: [], aws: [] },
  viewer: { github: ['contributors'], azure: [], aws: [] },
}

/** TEAM_GITHUB_ROLE_TEAMS="role:team,role:none" moves a role to another allowlisted org team, or to none. */
function configured(role: ControllerRole, system: ProvisionedSystem): readonly string[] {
  const base = ROLE_ACCESS[role]?.[system] ?? []
  if (system !== 'github') return base
  const set = listEnv('TEAM_GITHUB_ROLE_TEAMS', '')
    .map(e => e.split(':').map(s => s.trim()))
    .find(([r, t]) => r === role && (t === 'none' || githubTeams().includes(t)))
  if (!set) return base
  const repo = base.filter(t => t === ROOT_REPO)
  return set[1] === 'none' ? repo : [set[1], ...repo]
}

/** The role's targets in one system, with the root repo resolved (dropped when TEAM_GITHUB_ROOT_REPO is unset). */
export function roleTargets(role: ControllerRole, system: ProvisionedSystem): { targets: string[]; unresolved: string[] } {
  const out: string[] = []
  const unresolved: string[] = []
  for (const t of configured(role, system)) {
    if (t !== ROOT_REPO) out.push(t)
    else if (githubRootRepo()) out.push(`repo:${githubRootRepo()}`)
    else unresolved.push('the root repo')
  }
  return { targets: out, unresolved }
}
