import { CONTROLLER_ROLES, hasControllerScope, isControllerRole, type ControllerRole, type ScopeHolder } from '@/lib/controller-auth/roles'
import { TeamError } from '../errors'

// Which development secrets the broker may hand out. The ids are fixed here: nothing a caller sends ever names a
// secret, so a bundle can only hold the jeffi/*local secrets and the jeffi/dev/ namespace. infra/docs/TEAM_DEV_CREDENTIALS.md.

export const DEV_SETS = {
  app: { source: 'jeffi/local', label: 'Apps (controller, store, admin, business, showcase)' },
  messaging: { source: 'jeffi/messaging/local', label: 'Messaging service' },
  documents: { source: 'jeffi/documents/local', label: 'Document service' },
  'public-api': { source: 'jeffi/public-api/local', label: 'Public API service' },
  mobile: { source: 'jeffi/mobile/local', label: 'Mobile service' },
} as const

export type DevSet = keyof typeof DEV_SETS
export const DEV_SET_NAMES = Object.keys(DEV_SETS) as DevSet[]
export const isDevSet = (v: unknown): v is DevSet => typeof v === 'string' && Object.prototype.hasOwnProperty.call(DEV_SETS, v)

/** Where a credential added through the controller is kept, in Secrets Manager and (dashed) in Key Vault. */
export const devSecretId = (set: DevSet, name: string) => `jeffi/dev/${set}/${name}`

/** Off until the founder turns it on, on every host: a release alone hands nothing out. */
export const devCredentialsEnabled = () => process.env.TEAM_DEV_CREDENTIALS === 'on'

export const NAME_RE = /^[A-Z][A-Z0-9_]{1,63}$/

// Names that change what a developer's machine runs or where it sends traffic: never added through the controller.
const DENIED = new Set(['PATH', 'HOME', 'SHELL', 'USER', 'LOGNAME', 'TMPDIR', 'IFS', 'ENV', 'BASH_ENV', 'PROMPT_COMMAND', 'EDITOR', 'VISUAL', 'PAGER', 'NODE_ENV', 'NODE_OPTIONS', 'NODE_PATH', 'NODE_EXTRA_CA_CERTS', 'NODE_TLS_REJECT_UNAUTHORIZED', 'NODE_REPL_EXTERNAL_MODULE', 'SSL_CERT_FILE', 'SSL_CERT_DIR', 'CURL_CA_BUNDLE', 'AWS_CA_BUNDLE', 'AWS_CONFIG_FILE', 'AWS_SHARED_CREDENTIALS_FILE', 'AWS_PROFILE', 'JEFFI_TEAM_ENV', 'TEAM_DEV_CREDENTIALS'])
const DENIED_PREFIXES = ['LD_', 'DYLD_', 'NPM_CONFIG_', 'GIT_', 'SSH_', 'PYTHON', 'PERL', 'RUBY', 'AWS_ENDPOINT', 'XDG_']

export function nameProblem(name: unknown): string | null {
  if (typeof name !== 'string' || !NAME_RE.test(name)) return 'Use capital letters, digits and underscores (2 to 64), starting with a letter.'
  if (DENIED.has(name) || DENIED_PREFIXES.some((p) => name.startsWith(p)) || name.endsWith('_PROXY')) return `${name} changes how a developer’s machine runs, so it can’t be added here.`
  return null
}

export const DEFAULT_ROLES: ControllerRole[] = ['administrator', 'manager', 'developer']

/** A stored role list, cleaned; null = the default. Administrators always keep every credential. */
export function rolesOf(stored: unknown): ControllerRole[] {
  if (!Array.isArray(stored)) return DEFAULT_ROLES
  return CONTROLLER_ROLES.filter((r) => r === 'administrator' || stored.includes(r))
}

export function parseRoles(raw: unknown): ControllerRole[] {
  if (!Array.isArray(raw) || !raw.every(isControllerRole)) throw new TeamError(400, 'Unknown role.')
  return rolesOf(raw)
}

/** A member gets a name when their scopes include dev credentials and their role is on its list. */
export function mayReceive(member: Exclude<ScopeHolder, string>, roles: readonly ControllerRole[]): boolean {
  return hasControllerScope(member, 'devcreds:read') && (roles as readonly string[]).includes(member.role)
}
