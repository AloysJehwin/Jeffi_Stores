import { ROUTES, type AppName, type HostClass, type PathMatch, type RouteRule } from '@/lib/service-routing'

// The ingress side of lib/service-routing.ts: Traefik routes that send each (host, path) where routeFor does.
// Traefik picks the highest-priority router that matches, across every IngressRoute in the cluster, so
// the table's order becomes priorities inside a band: hosts of one store or the platform never overlap,
// and the catch-all for unclaimed hosts sits in a lower band than every named host.

export const EDGE_NS = 'jeffi-edge'
export const STRIP_ASSET_PREFIX = { name: 'strip-asset-prefix', namespace: EDGE_NS }

// Bands: a store's or the platform's named hosts; the platform's catch-all for hosts no store claims, below
// every route left at Traefik's default priority (its rule's length; public-api, mobile, documents); and
// routes that must beat both on a shared host (a store's own-key webhook on the platform host).
export const PRIORITY_BAND = { named: 1000, catchAll: 0, override: 2000 } as const

export interface HostGroup {
  classes: Exclude<HostClass, 'any'>[]
  /** A Traefik host matcher, e.g. Host(`a`) || Host(`b`) or HostRegexp(`…`). */
  match: string
}

export interface Backend {
  name: string
  port: number
  namespace?: string
}

// Round robin over the service's ready pods, with the timeouts of jeffi-edge's ServersTransport (30-edge.yaml).
export const balanced = (b: Backend) => ({
  ...b,
  strategy: 'RoundRobin' as const,
  passHostHeader: true,
  serversTransport: `${EDGE_NS}-backend@kubernetescrd`,
})

// What a route serves (`service`: a Node service's public pages). Each class has its own budgets and middleware
// chain in jeffi-edge (infra/docs/plans/infra/EDGE_AND_NETWORK.md).
export type RouteClass = 'static' | 'page' | 'api' | 'admin' | 'auth' | 'webhook' | 'service'

export type MiddlewareRef = { name: string; namespace?: string }

/**
 * A class's middleware chain in jeffi-edge (30-edge.yaml). `cloudFront` picks the chain whose budgets key on
 * the viewer address CloudFront appended to X-Forwarded-For; `retry` the page chain that sends a request
 * again when a pod never received it (GET and HEAD only; the static chain always does).
 */
export function classMiddleware(cls: RouteClass, opts: { cloudFront?: boolean; retry?: boolean } = {}): MiddlewareRef {
  // Store APIs share the pages' budgets; they are never retried.
  const chain = cls === 'api' ? 'page' : cls === 'page' && opts.retry ? 'page-get' : cls
  return { name: `class-${chain}${opts.cloudFront ? '-cf' : ''}`, namespace: EDGE_NS }
}

// Sign-in and OTP paths (and everything below them): a strict budget and a small body.
export const AUTH_PATHS = [
  '/api/auth/send-otp', '/api/auth/verify-otp', '/api/auth/login', '/api/auth/signup', '/api/auth/phone',
  '/api/business/login', '/api/business/signup', '/api/staff/auth', '/api/admin/auth', '/api/admin/mfa',
  '/api/admin/cli-auth', '/api/admin/account/mobile', '/api/controller/auth', '/api/certportal/auth',
  '/api/ecom/auth/send-otp', '/api/ecom/auth/verify-otp', '/api/ecom/auth/phone', '/api/ecom/account/email',
  '/api/ecom/account/phone', '/api/ecom/claim', '/api/dev-cli',
]

// Provider callbacks, Myntra's two included (rewritten to its webhook by the storefront's next.config).
export const WEBHOOK_PATHS = ['/api/webhooks', '/storefront/v4', '/failureinventory']

const q = (s: string) => `\`${s}\``

export const hostMatch = (hosts: string[]) => hosts.map(h => `Host(${q(h)})`).join(' || ')

// RE2 (Go) has no lookaround and takes flags inline.
const regex = (re: RegExp) => `${re.flags.includes('i') ? '(?i)' : ''}${re.source}`

export function pathRule(m: PathMatch): string {
  if ('prefix' in m) return `PathPrefix(${q(m.prefix)})`
  if ('under' in m) return `Path(${q(m.under)}) || PathPrefix(${q(m.under + '/')})`
  if ('exact' in m) return `Path(${q(m.exact)})`
  return `PathRegexp(${q(regex(m.pattern))})`
}

const or = (parts: string[]) => (parts.length === 1 ? parts[0] : parts.map(p => `(${p})`).join(' || '))

/** Whether the match takes `path` and everything below it. */
const covers = (m: PathMatch, path: string): boolean => {
  if ('prefix' in m) return path.startsWith(m.prefix)
  if ('under' in m) return path === m.under || path.startsWith(`${m.under}/`)
  return false
}

/** Whether the match takes `path` or anything below it. */
const overlaps = (m: PathMatch, path: string): boolean => {
  if ('prefix' in m) return covers(m, path) || m.prefix.startsWith(`${path}/`)
  if ('under' in m) return covers(m, path) || m.under.startsWith(`${path}/`)
  if ('exact' in m) return m.exact === path || m.exact.startsWith(`${path}/`)
  return false
}

// The class of a rule's paths once sign-in and webhook paths are split out of them.
function ruleClass(rule: RouteRule): RouteClass {
  if (rule.strip || rule.paths?.some(m => 'pattern' in m || ('prefix' in m && m.prefix === '/_next/'))) return 'static'
  const paths = (rule.paths ?? []).map(m => ('under' in m ? m.under : 'prefix' in m ? m.prefix : 'exact' in m ? m.exact : ''))
  if (paths.length && paths.every(p => p.startsWith('/api/'))) return rule.app === 'storefront' ? 'api' : 'admin'
  if (rule.app === 'admin' || rule.hosts === 'platform-controller' || rule.hosts === 'platform-admin') return 'admin'
  if (paths.length && paths.every(p => p.startsWith('/admin'))) return 'admin'
  return 'page'
}

export interface TraefikRoute {
  match: string
  kind: 'Rule'
  priority: number
  middlewares?: MiddlewareRef[]
  services: ReturnType<typeof balanced>[]
}

/**
 * The routes for a set of hosts that share TLS and middlewares (one IngressRoute). Rules whose app has no
 * backend here are left out: a store has no controller, so those paths fall through to the next rule.
 * A rule becomes several routes of one priority, one per class, whose matches never overlap.
 */
export function trafficRoutes(opts: {
  groups: HostGroup[]
  backends: Partial<Record<AppName, Backend>>
  middlewares?: MiddlewareRef[]
  band: number
  /** The entry point CloudFront connects to. */
  cloudFront?: boolean
}): TraefikRoute[] {
  const out: TraefikRoute[] = []
  // Split-out paths an earlier rule already takes whole, on every host.
  const claimed = new Set<string>()
  ROUTES.forEach((rule, i) => {
    const backend = opts.backends[rule.app]
    if (!backend) return
    const groups = opts.groups.filter(g => rule.hosts === 'any' || g.classes.includes(rule.hosts))
    if (!groups.length) return
    const hosts = or(groups.map(g => g.match))
    const base = rule.paths ? `(${hosts}) && (${or(rule.paths.map(pathRule))})` : `(${hosts})`
    const reached = (list: string[]) => list.filter(p => !claimed.has(p) && (!rule.paths || rule.paths.some(m => overlaps(m, p))))
    const webhooks = reached(WEBHOOK_PATHS)
    const auth = reached(AUTH_PATHS)
    if (rule.hosts === 'any') for (const p of [...webhooks, ...auth]) if (rule.paths?.some(m => covers(m, p))) claimed.add(p)

    const add = (match: string, cls: RouteClass, retry = false) =>
      out.push({
        match,
        kind: 'Rule',
        priority: opts.band + ROUTES.length - i,
        middlewares: [...(opts.middlewares ?? []), classMiddleware(cls, { cloudFront: opts.cloudFront, retry }), ...(rule.strip ? [STRIP_ASSET_PREFIX] : [])],
        services: [balanced(backend)],
      })
    const only = (paths: string[]) => `${base} && (${or(paths.map(under => pathRule({ under })))})`
    if (webhooks.length) add(only(webhooks), 'webhook')
    if (auth.length) add(only(auth), 'auth')

    const rest = [base, ...[...webhooks, ...auth].map(p => `!Path(${q(p)}) && !PathPrefix(${q(p + '/')})`)].join(' && ')
    const cls = ruleClass(rule)
    if (cls !== 'page') return void add(rest, cls)
    // Pages also take server-action POSTs, which must not be sent twice.
    add(`${rest} && (Method(${q('GET')}) || Method(${q('HEAD')}))`, cls, true)
    add(`${rest} && !Method(${q('GET')}) && !Method(${q('HEAD')})`, cls)
  })
  return out
}
