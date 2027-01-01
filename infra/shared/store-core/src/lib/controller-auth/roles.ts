// Controller roles, their scopes (a role's preset, or a member's own custom set) and which pages and APIs each scope opens. Pure: shared by middleware, the API gate,
// the controller layout (nav) and the Team & access page. A role's preset is ROLE_SCOPES unless an administrator edited
// it (controller_role_scopes); sessions and member rows carry that edited set as `preset`. The controller's identity is
// its own (controller_users), so none of this relates to store-admin roles or scopes.

export const CONTROLLER_ROLES = ['administrator', 'manager', 'developer', 'finance', 'support', 'viewer'] as const
export type ControllerRole = (typeof CONTROLLER_ROLES)[number]

/** Higher manages lower. developer, finance and support are peers. */
export const ROLE_RANK: Record<ControllerRole, number> = { administrator: 100, manager: 80, developer: 40, finance: 40, support: 40, viewer: 10 }

export const ROLE_LABELS: Record<ControllerRole, string> = {
  administrator: 'Administrator',
  manager: 'Manager',
  developer: 'Developer',
  finance: 'Finance',
  support: 'Support',
  viewer: 'Viewer',
}

export const ROLE_DESCRIPTIONS: Record<ControllerRole, string> = {
  administrator: 'Everything, including approving cloud access. Bootstrap owners are administrators.',
  manager: 'Everything except approving cloud access; manages the roles below.',
  developer: 'Infrastructure and instances, read only. Dev credentials for local work.',
  finance: 'Billing and pricing.',
  support: 'The owner support tool; stores read only.',
  viewer: 'Read only.',
}

export const CONTROLLER_AREAS = ['overview', 'tenants', 'billing', 'pricing', 'numbers', 'templates', 'providers', 'outreach', 'support', 'infrastructure', 'audit', 'team', 'devcreds', 'platform', 'collab', 'marketing'] as const
export type ControllerArea = (typeof CONTROLLER_AREAS)[number]

export const AREA_LABELS: Record<ControllerArea, string> = {
  overview: 'Overview',
  tenants: 'Stores and approvals',
  billing: 'Billing',
  pricing: 'Pricing and domains',
  numbers: 'Numbers',
  templates: 'Templates',
  providers: 'Providers',
  outreach: 'Workflows',
  support: 'Support',
  infrastructure: 'Instances and clouds',
  audit: 'Audit',
  team: 'Team & access',
  devcreds: 'Dev credentials',
  platform: 'Other platform APIs',
  collab: 'Team hub',
  marketing: 'Marketing',
}

/** `<area>:read`, `<area>:write`, or `access:approve` (approving cloud access grants). */
export type ControllerScope = `${ControllerArea}:read` | `${ControllerArea}:write` | 'access:approve'

const r = (...a: ControllerArea[]) => a.map(x => `${x}:read` as ControllerScope)
const rw = (...a: ControllerArea[]) => a.flatMap(x => [`${x}:read`, `${x}:write`] as ControllerScope[])

// Team chat is for every member, so every role holds the Team hub.
export const ROLE_SCOPES: Record<ControllerRole, readonly ControllerScope[]> = {
  administrator: [...rw(...CONTROLLER_AREAS), 'access:approve'],
  manager: rw(...CONTROLLER_AREAS),
  developer: [...r('overview', 'infrastructure', 'tenants'), ...rw('devcreds', 'collab')],
  finance: [...r('overview', 'tenants'), ...rw('billing', 'pricing', 'collab')],
  support: [...r('overview', 'tenants'), ...rw('support', 'collab')],
  viewer: [...r('overview', 'tenants', 'billing', 'pricing', 'numbers', 'templates', 'providers', 'outreach', 'support', 'infrastructure', 'marketing'), ...rw('collab')],
}

export const isControllerRole = (v: unknown): v is ControllerRole => typeof v === 'string' && (CONTROLLER_ROLES as readonly string[]).includes(v)

/** Scopes a role keeps whatever its edited preset says: administrators always manage the team and roles; everyone keeps the Team hub. */
export const LOCKED_ROLE_SCOPES: Partial<Record<ControllerRole, readonly ControllerScope[]>> = {
  administrator: ['team:read', 'team:write', 'collab:read', 'collab:write'],
  manager: ['collab:read', 'collab:write'],
  developer: ['collab:read', 'collab:write'],
  finance: ['collab:read', 'collab:write'],
  support: ['collab:read', 'collab:write'],
  viewer: ['collab:read', 'collab:write'],
}
export const lockedScopes = (role: string): readonly ControllerScope[] => (isControllerRole(role) ? (LOCKED_ROLE_SCOPES[role] ?? []) : [])

/** Edited presets by role (controller_role_scopes); a role without one uses ROLE_SCOPES. */
export type RolePresets = Partial<Record<ControllerRole, readonly string[] | null>>

/** Every scope in the catalog, in display order. */
export const ALL_SCOPES: readonly ControllerScope[] = [...rw(...CONTROLLER_AREAS), 'access:approve']
const SCOPE_SET = new Set<string>(ALL_SCOPES)

/** Whoever holds scopes: a bare role (its built-in preset) or a member with their own custom set (null/absent = the
 *  preset) and their role's edited preset (null/absent = the built-in one). */
export type ScopeHolder = string | { role: string; scopes?: readonly string[] | null; preset?: readonly string[] | null }

/** A role's preset: its edited set when one is stored (cleaned, locked scopes kept), else the built-in one. */
export function presetScopes(role: string, stored?: unknown): readonly ControllerScope[] {
  if (!isControllerRole(role)) return []
  const edited = normalizeScopes(stored)
  return edited ? withLockedScopes(role, edited) : ROLE_SCOPES[role]
}

/** The set plus whatever the role always keeps. */
export function withLockedScopes(role: string, scopes: ControllerScope[]): ControllerScope[] {
  const locked = lockedScopes(role)
  return locked.every(x => scopes.includes(x)) ? scopes : normalizeScopes([...scopes, ...locked])!
}

export function roleScopes(role: string, presets?: RolePresets | null): readonly ControllerScope[] {
  return presetScopes(role, isControllerRole(role) ? presets?.[role] : null)
}

export const scopeLabel = (s: ControllerScope) =>
  s === 'access:approve' ? 'Approve cloud access' : `${AREA_LABELS[s.split(':')[0] as ControllerArea]} (${s.endsWith(':write') ? 'write' : 'read'})`

/** A clean scope set: catalog order, no duplicates, write implies read. Strict (the API) returns null on anything
 *  that isn't an array of known scopes; lenient (reading storage) drops unknown entries and returns null for a non-array. */
export function normalizeScopes(raw: unknown, strict = false): ControllerScope[] | null {
  if (!Array.isArray(raw)) return null
  if (strict && raw.some(x => typeof x !== 'string' || !SCOPE_SET.has(x))) return null
  const have = new Set(raw.filter((x): x is string => typeof x === 'string' && SCOPE_SET.has(x)))
  for (const x of [...have]) if (x.endsWith(':write')) have.add(x.replace(/:write$/, ':read'))
  return ALL_SCOPES.filter(x => have.has(x))
}

/** A member's stored custom scopes: null (= role preset) for administrators, an unset column or junk. */
export function customScopesOf(role: string, raw: unknown): ControllerScope[] | null {
  if (role === 'administrator') return null
  const set = normalizeScopes(raw)
  return set && withLockedScopes(role, set)
}

/** What the holder may do: their custom scopes when set, else their role's preset. Administrators always use the preset. */
export function effectiveScopes(who: ScopeHolder): readonly ControllerScope[] {
  if (typeof who === 'string') return roleScopes(who)
  if (!isControllerRole(who.role)) return []
  return customScopesOf(who.role, who.scopes) ?? presetScopes(who.role, who.preset)
}

export const sameScopes = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every(x => b.includes(x))

/** True when the member's scopes differ from their role's preset. */
export function isCustomScopes(who: Exclude<ScopeHolder, string>): boolean {
  return !sameScopes(effectiveScopes(who), presetScopes(who.role, who.preset))
}

/** Write implies read. */
export function hasControllerScope(who: ScopeHolder, scope: ControllerScope): boolean {
  const have = effectiveScopes(who)
  if (have.includes(scope)) return true
  return scope.endsWith(':read') && have.includes(scope.replace(/:read$/, ':write') as ControllerScope)
}

/** Scopes whose state differs between two sets and that the actor doesn't hold themselves: a member can only give or
 *  take what they hold. Empty = the change is allowed. */
export function ungrantableScopes(actor: ScopeHolder, before: readonly string[], after: readonly string[]): ControllerScope[] {
  return ALL_SCOPES.filter(s => before.includes(s) !== after.includes(s) && !hasControllerScope(actor, s))
}

/** Who may change whom: team:write and strictly higher rank, or an administrator over another administrator who isn't
 *  a bootstrap owner. Nobody manages themselves; bootstrap owners can't be removed or demoted from the panel. */
export function canManage(actor: { id: string } & Exclude<ScopeHolder, string>, target: { id: string; role: string; owner?: boolean }): boolean {
  if (actor.id === target.id || target.owner) return false
  if (!isControllerRole(actor.role) || !isControllerRole(target.role) || !hasControllerScope(actor, 'team:write')) return false
  if (actor.role === 'administrator' && target.role === 'administrator') return true
  return ROLE_RANK[actor.role] > ROLE_RANK[target.role]
}

/** Only administrators edit role presets (the administrator role always keeps team:write). */
export function canEditRoles(who: ScopeHolder): boolean {
  return (typeof who === 'string' ? who : who.role) === 'administrator' && hasControllerScope(who, 'team:write')
}

/** Roles the actor may give: below their own rank (an administrator may also make administrators). */
export function assignableRoles(actor: ScopeHolder): ControllerRole[] {
  const role = typeof actor === 'string' ? actor : actor.role
  if (!isControllerRole(role) || !hasControllerScope(actor, 'team:write')) return []
  return CONTROLLER_ROLES.filter(x => (role === 'administrator' ? true : ROLE_RANK[x] < ROLE_RANK[role]))
}

const under = (path: string, prefix: string) => path === prefix || path.startsWith(prefix + '/')

// Page paths as the browser sees them on controller.<root> (no /controller prefix).
const PAGE_AREAS: Array<[string, ControllerArea]> = [
  ['/overview', 'overview'],
  ['/tenants', 'tenants'],
  ['/store-status', 'tenants'],
  ['/google-ads', 'tenants'],
  ['/approvals', 'tenants'],
  ['/billing', 'billing'],
  ['/spend', 'billing'],
  ['/pricing', 'pricing'],
  ['/domains', 'pricing'],
  ['/numbers', 'numbers'],
  ['/templates', 'templates'],
  ['/providers/numbers', 'numbers'],
  ['/providers', 'providers'],
  ['/platform-apps', 'providers'],
  ['/workflows', 'outreach'],
  ['/marketing', 'marketing'],
  ['/outreach', 'outreach'],
  ['/support', 'support'],
  ['/team/dev-credentials', 'devcreds'],
  ['/team-hub', 'collab'],
  ['/team', 'team'],
  ['/instances', 'infrastructure'],
  ['/infrastructure', 'infrastructure'],
  ['/audit', 'audit'],
]

/** Pages every active member may open whatever their role. */
const SELF_PAGES = ['/profile', '/settings', '/no-access', '/cli']

/** The area a page belongs to; null = any signed-in member (their own profile). Unknown pages need 'platform'. */
export function pageArea(path: string): ControllerArea | null {
  const p = path.replace(/\/+$/, '') || '/'
  if (p === '/') return 'overview'
  if (SELF_PAGES.some(s => under(p, s))) return null
  return PAGE_AREAS.find(([prefix]) => under(p, prefix))?.[1] ?? 'platform'
}

const ECOM_AREAS: Array<[string, ControllerArea]> = [
  ['customers', 'tenants'],
  ['store-status', 'tenants'],
  ['kyc', 'tenants'],
  ['google-ads', 'tenants'],
  ['instances', 'infrastructure'],
  ['migrations', 'infrastructure'],
  ['infrastructure', 'infrastructure'],
  ['support', 'support'],
  ['billing', 'billing'],
  ['ai-pricing', 'pricing'],
  ['compute-pricing', 'pricing'],
  ['message-pricing', 'pricing'],
  ['margins', 'pricing'],
  ['messaging-addon-pricing', 'pricing'],
  ['domains', 'pricing'],
  // Pricing → Countries; confirming, the currencies charged and the LUT stay the founder's (countryPricesGate).
  ['country-prices', 'pricing'],
  ['numbers', 'numbers'],
  ['templates', 'templates'],
  ['outreach', 'outreach'],
]

// /api/admin/ecom/<tenantId>/<sub>
const TENANT_SUB_AREAS: Record<string, ControllerArea> = {
  // The store's country, currency and tax: edited on its Overview with ecom_customers:write, a Stores scope.
  region: 'tenants',
  wallet: 'billing',
  'reconcile-settlements': 'billing',
  'payout-account': 'billing',
  shipments: 'billing',
  'upi-mode': 'billing',
  'delivery-mode': 'billing',
  numbers: 'numbers',
  'messaging-senders': 'numbers',
  dns: 'infrastructure',
  certs: 'infrastructure',
  compute: 'infrastructure',
}

const ADMIN_AREAS: Array<[string, ControllerArea]> = [
  ['/api/admin/settings/providers', 'providers'],
  ['/api/admin/setup-guide/platform', 'providers'],
  ['/api/admin/settings/messaging-numbers', 'numbers'],
  // Audit's filter value help (the shared admin route; the entity holds audit:read itself).
  ['/api/admin/filters/platform.audit', 'audit'],
  // Outreach contacts' filter value help and export (shared admin routes; the entity checks outreach:read itself).
  ['/api/admin/filters/outreach.contacts', 'outreach'],
  ['/api/admin/export/outreach.contacts', 'outreach'],
  // Social posts: the store admin's routes, acting for ecom's own accounts when a controller member calls (lib/social/owner.ts).
  ['/api/admin/social-posts', 'marketing'],
  ['/api/admin/social', 'marketing'],
]

// AI and media endpoints shared by pages in several areas (Messaging on 'platform', Social posts on 'marketing'):
// either area's scope opens them.
const SHARED_ADMIN_APIS: Array<[string, ControllerArea[]]> = [
  ['/api/admin/ai', ['platform', 'marketing']],
  ['/api/admin/ai-enrich-field', ['platform', 'marketing']],
  ['/api/admin/uploads', ['platform', 'marketing']],
  ['/api/admin/media/videos/upload-url', ['platform', 'marketing']],
  ['/api/gallery/upload', ['platform', 'marketing']],
]

const CONTROLLER_API_AREAS: Array<[string, ControllerArea]> = [
  ['/api/controller/team/dev-credentials', 'devcreds'],
  ['/api/controller/team-hub', 'collab'],
  ['/api/controller/team', 'team'],
  ['/api/controller/audit', 'audit'],
  ['/api/controller/providers', 'providers'],
  ['/api/controller/support', 'support'],
  ['/api/controller/infrastructure', 'infrastructure'],
  ['/api/controller/marketing', 'marketing'],
]

/** Controller APIs any active member may call (their own profile and session, and search). */
// Search returns only the record types the member's scopes open (the handler checks each).
// '/api/controller/cli': a member's own terminals. '/api/controller/agent': the assistant (its handlers check overview:read and each tool its own scope).
// '/api/controller/widget-layouts': a member's own card layouts (the team default checks team:write in the handler).
const SELF_APIS = ['/api/controller/profile', '/api/controller/auth', '/api/controller/search', '/api/controller/cli', '/api/controller/agent', '/api/controller/widget-layouts']

/** The area an API path belongs to on the controller host; null = self-service; unknown paths need 'platform'. */
export function apiArea(path: string): ControllerArea | null {
  if (SELF_APIS.some(s => under(path, s))) return null
  const c = CONTROLLER_API_AREAS.find(([prefix]) => under(path, prefix))
  if (c) return c[1]
  if (under(path, '/api/admin/ecom')) {
    const [first, second] = path.slice('/api/admin/ecom/'.length).split('/')
    const hit = ECOM_AREAS.find(([seg]) => seg === first)
    if (hit) return hit[1]
    if (first && /^[0-9a-f-]{36}$/i.test(first) && second) return TENANT_SUB_AREAS[second] ?? 'platform'
    return 'platform'
  }
  return ADMIN_AREAS.find(([prefix]) => under(path, prefix))?.[1] ?? 'platform'
}

const READ_METHODS = ['GET', 'HEAD', 'OPTIONS']
export const isReadMethod = (method: string) => READ_METHODS.includes((method || 'GET').toUpperCase())

export function scopeFor(area: ControllerArea, method: string): ControllerScope {
  return `${area}:${isReadMethod(method) ? 'read' : 'write'}` as ControllerScope
}

/** null = allowed. */
export function pageRefusal(who: ScopeHolder, path: string): ControllerScope | null {
  const area = pageArea(path)
  if (!area) return null
  const need = scopeFor(area, 'GET')
  return hasControllerScope(who, need) ? null : need
}

/** null = allowed. */
export function apiRefusal(who: ScopeHolder, path: string, method: string): ControllerScope | null {
  const shared = SHARED_ADMIN_APIS.find(([prefix]) => under(path, prefix))?.[1]
  if (shared) {
    const needs = shared.map(a => scopeFor(a, method))
    return needs.some(n => hasControllerScope(who, n)) ? null : needs[0]
  }
  const area = apiArea(path)
  if (!area) return null
  const need = scopeFor(area, method)
  return hasControllerScope(who, need) ? null : need
}

/** The first page a member can open: the overview, else their profile. */
export function homeFor(who: ScopeHolder): string {
  return hasControllerScope(who, 'overview:read') ? '/' : '/profile'
}
