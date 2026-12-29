import 'server-only'
import manifestJson from '../../../../cli/manifest/admin-api.json'

// The admin API as the assistant sees it: the CLI's route manifest (infra/scripts/gen-admin-manifest.ts), bundled
// into the build because production has no source tree to walk. Only admin-service routes: the assistant's
// calls go to the store's own admin host.

type Schema = Record<string, any>

interface ManifestRoute {
  host: string
  method: string
  path: string
  pathParams: { name: string; catchAll: boolean; optional: boolean }[]
  query: string[]
  queryParams?: { name: string; required?: boolean; schema: Schema }[]
  scope: string | null
  body: Schema | null
  bodySource?: string
  bodyContentType?: string
  bodyAlternatives?: { contentType: string; schema: Schema }[]
  noBody?: boolean
  bodyUnknown?: boolean
  summary: string | null
  hidden?: boolean
}

interface Route extends ManifestRoute {
  re: RegExp
  /** Per segment: 0 literal, 1 param, 2 catch-all. Next serves the lowest. */
  rank: number[]
}

export const FORBIDDEN_PATH_RE = /^\/api\/admin\/(agent\/|team\b|admins\b|auth\b|settings\/admins)/

const METHOD_ORDER = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']
const LIST_BUDGET = 9000
const FIELDS_SHOWN = 10

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function compile(r: ManifestRoute): Route {
  const params = new Map(r.pathParams.map(p => [p.name, p]))
  const rank: number[] = []
  const parts = r.path
    .split('/')
    .slice(1)
    .map(seg => {
      const m = /^\{(?:\.\.\.)?([^}]+)\}$/.exec(seg)
      if (!m) {
        rank.push(0)
        return '/' + escapeRe(seg)
      }
      const p = params.get(m[1])
      if (p?.catchAll) {
        rank.push(2)
        return p.optional ? '(?:/[^?#]+)?' : '/[^?#]+'
      }
      rank.push(1)
      return '/[^/?#]+'
    })
  return { ...r, re: new RegExp(`^${parts.join('')}$`), rank }
}

let cache: Route[] | null = null
function routes(): Route[] {
  cache ??= (manifestJson as unknown as { routes: ManifestRoute[] }).routes
    .filter(r => r.host === 'admin' && !r.hidden && r.path.startsWith('/api/admin/') && !FORBIDDEN_PATH_RE.test(r.path))
    .map(compile)
  return cache
}

const cleanPath = (p: string) => p.trim().split(/[?#]/)[0].replace(/\/+$/, '')
const key = (r: { method: string; path: string }) => `${r.method} ${r.path}`

function byRank(a: Route, b: Route): number {
  for (let i = 0; i < Math.min(a.rank.length, b.rank.length); i++) if (a.rank[i] !== b.rank[i]) return a.rank[i] - b.rank[i]
  return b.rank.length - a.rank.length
}

const byPath = (a: Route, b: Route) => a.path.localeCompare(b.path) || METHOD_ORDER.indexOf(a.method) - METHOD_ORDER.indexOf(b.method)

// Ids in a concrete path say nothing about which route was meant.
const looksLikeId = (s: string) => /^\d+$|^[0-9a-f-]{16,}$|^[A-Za-z0-9_-]{24,}$/i.test(s)

/** The routes nearest a path that matched nothing (or not with this method). */
export function closestRoutes(method: string, rawPath: string, n = 8): string[] {
  const segs = cleanPath(rawPath).split('/').filter(Boolean)
  const words = new Set(segs.slice(2).filter(s => !looksLikeId(s)))
  return routes()
    .map(r => {
      const rs = r.path.split('/').filter(Boolean)
      let prefix = 0
      while (prefix < Math.min(rs.length, segs.length) && (rs[prefix] === segs[prefix] || rs[prefix].startsWith('{'))) prefix++
      const shared = rs.slice(2).filter(s => !s.startsWith('{') && words.has(s)).length
      return { r, score: prefix * 2 + shared * 3 - Math.abs(rs.length - segs.length) + (r.method === method ? 2 : 0) }
    })
    .sort((a, b) => b.score - a.score || byPath(a.r, b.r))
    .slice(0, n)
    .map(x => key(x.r))
}

/** The route Next would serve for this method and concrete path (HEAD is served by GET). */
export function resolveRoute(method: string, rawPath: string): { ok: true; route: Route } | { ok: false; error: string; closest: string[] } {
  const path = cleanPath(rawPath)
  const m = method === 'HEAD' ? 'GET' : method
  const hits = routes().filter(r => r.re.test(path))
  if (!hits.length) return { ok: false, error: `No admin API route matches ${path}.`, closest: closestRoutes(m, path) }
  const file = hits.sort(byRank)[0].path
  const same = hits.filter(r => r.path === file)
  const route = same.find(r => r.method === m)
  if (route) return { ok: true, route }
  return { ok: false, error: `${file} has no ${m}; it accepts ${same.map(r => r.method).join(', ')}.`, closest: closestRoutes(m, path) }
}

// ── Bodies ────────────────────────────────────────────────────────────────────────────────

/** The JSON body schema the route reads; null when it reads none or only takes multipart. */
function jsonBody(r: ManifestRoute): Schema | null {
  if (!r.bodyContentType || r.bodyContentType === 'application/json') return r.body
  return r.bodyAlternatives?.find(a => a.contentType === 'application/json')?.schema ?? null
}

const multipartOnly = (r: ManifestRoute) => r.bodyContentType === 'multipart/form-data' && !jsonBody(r)

interface Shape {
  props: Record<string, Schema>
  required: string[]
  open: boolean
}

/** The object shapes a body may take (one per anyOf branch); null when the schema can't be checked. */
function shapes(s: Schema | null | undefined): Shape[] | null {
  if (!s || s.raw) return null
  const alts = (s.anyOf ?? s.oneOf) as Schema[] | undefined
  if (Array.isArray(alts)) {
    const out = alts.flatMap(a => shapes(a) ?? [])
    return out.length ? out : null
  }
  if (Array.isArray(s.allOf)) {
    const parts = (s.allOf as Schema[]).map(a => shapes(a)?.[0])
    if (parts.some(p => !p)) return null
    return [
      {
        props: Object.assign({}, ...parts.map(p => p!.props)),
        required: parts.flatMap(p => p!.required),
        open: parts.some(p => p!.open),
      },
    ]
  }
  if (!s.properties || typeof s.properties !== 'object') return null
  return [{ props: s.properties, required: Array.isArray(s.required) ? s.required : [], open: !!s.additionalProperties }]
}

function typeName(s: Schema | undefined): string {
  if (!s) return 'any'
  if ('const' in s) return JSON.stringify(s.const)
  if (Array.isArray(s.enum)) return s.enum.length <= 6 ? s.enum.map(v => JSON.stringify(v)).join('|') : 'enum'
  const t: string[] = (Array.isArray(s.type) ? s.type : s.type ? [s.type] : []).filter((x: string) => x !== 'null')
  if (t.length === 1 && t[0] === 'array') return `${typeName(s.items)}[]`
  return t.length ? t.join('|') : 'any'
}

const fieldList = (sh: Shape, max = FIELDS_SHOWN) => {
  const req = new Set(sh.required)
  const all = Object.entries(sh.props).map(([k, v]) => `${k}${req.has(k) ? '*' : ''}:${typeName(v)}`)
  return all.length > max ? `${all.slice(0, max).join(', ')}, +${all.length - max} more` : all.join(', ')
}

function bodySummary(r: ManifestRoute): string | undefined {
  if (r.noBody || (!r.body && r.method !== 'GET')) return r.method === 'GET' ? undefined : 'none'
  if (multipartOnly(r)) return 'multipart/form-data upload (not callable as JSON)'
  if (r.bodyUnknown || r.body?.raw) return 'not known statically'
  const sh = shapes(jsonBody(r))
  if (!sh) return jsonBody(r)?.type ? String(jsonBody(r)!.type) : undefined
  const text = sh.slice(0, 3).map(x => (sh.length > 1 ? `{${fieldList(x, 6)}}` : fieldList(x))).join(' | ')
  return sh.length > 3 ? `${text} | +${sh.length - 3} more shapes` : text
}

export interface BodyCheck {
  /** Refused: the call can't work as sent. */
  error?: string
  /** Proposed, flagged: the manifest's schema can lag the route, so stray fields only warn. */
  warning?: string
}

/** How this body fits the route's schema; null when it fits or there is no schema to check. */
export function checkBody(route: Route, body: unknown): BodyCheck | null {
  const label = key(route)
  if (multipartOnly(route)) return { error: `${label} takes a multipart/form-data upload; call_admin_api only sends JSON.` }
  const present = body !== null && body !== undefined
  if (route.noBody || (!route.body && !route.bodyUnknown)) {
    return present ? { warning: `${label} reads no request body as far as the manifest knows; the body is likely ignored.` } : null
  }
  if (route.bodyUnknown) return null
  const sh = shapes(jsonBody(route))
  if (!sh) return null
  if (present && (typeof body !== 'object' || Array.isArray(body))) return { error: `${label} takes a JSON object body.` }
  const keys = Object.keys((body as Record<string, unknown>) ?? {})
  const scored = sh.map(x => {
    const unknown = x.open ? [] : keys.filter(k => !(k in x.props))
    const missing = x.required.filter(k => !keys.includes(k))
    return { x, unknown, missing, cost: unknown.length + missing.length * 2 }
  })
  const best = scored.sort((a, b) => a.cost - b.cost)[0]
  if (!best.cost) return null
  const accepted = `Accepted fields: ${fieldList(best.x, 40)} (* = required).`
  // A validated schema rejects a missing required field anyway; an inferred one may be wrong.
  const validated = route.bodySource === 'zod' || route.bodySource === 'override'
  const out: BodyCheck = {}
  if (best.missing.length) {
    const text = `Body of ${label}: missing required ${best.missing.join(', ')}. ${accepted}`
    if (validated) out.error = text
    else out.warning = text
  }
  if (best.unknown.length && !out.error) {
    const text = `Body of ${label}: field(s) ${best.unknown.join(', ')} aren't in the route's schema and may be ignored. ${accepted}`
    out.warning = out.warning ? `${out.warning} ${text}` : text
  }
  return out
}

// ── Listing ───────────────────────────────────────────────────────────────────────────────

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

function entry(r: Route) {
  const body = bodySummary(r)
  return {
    method: r.method,
    path: r.path,
    ...(r.scope ? { scope: r.scope } : {}),
    ...(r.query.length ? { query: r.query } : {}),
    ...(body ? { body } : {}),
    ...(r.summary ? { summary: clip(r.summary, 90) } : {}),
  }
}

/** Route groups without a filter; with one, each route's method, scope, query names and body, cut to a budget. */
export function listRoutes(opts: { pathContains?: string; method?: string }) {
  const filter = (opts.pathContains ?? '').trim().toLowerCase()
  const method = (opts.method ?? '').trim().toUpperCase()
  const ofMethod = (r: Route) => !method || r.method === method
  if (!filter) {
    const all = routes().filter(ofMethod)
    if (!method) {
      const groups: Record<string, number> = {}
      for (const r of all) {
        const g = r.path.split('/').slice(0, 4).join('/')
        groups[g] = (groups[g] ?? 0) + 1
      }
      return {
        total: all.length,
        groups,
        note: 'Route groups with their route counts. Pass pathContains (e.g. "products/{id}/variants", "coupons") to list the routes.',
      }
    }
  }
  let found = routes().filter(r => ofMethod(r) && (!filter || r.path.toLowerCase().includes(filter)))
  // A concrete path ("/api/admin/products/<uuid>/units") lists the routes that serve it.
  if (!found.length && filter.startsWith('/api/admin/')) found = routes().filter(r => ofMethod(r) && r.re.test(cleanPath(filter)))
  found.sort(byPath)
  const out: ReturnType<typeof entry>[] = []
  let size = 0
  for (const r of found) {
    const e = entry(r)
    const len = JSON.stringify(e).length + 1
    if (size + len > LIST_BUDGET) break
    out.push(e)
    size += len
  }
  return {
    total: found.length,
    shown: out.length,
    ...(out.length < found.length ? { truncated: true, note: `Showing ${out.length} of ${found.length}. Narrow pathContains or pass method.` } : {}),
    ...(found.length ? {} : { closest: closestRoutes(method || 'GET', filter.startsWith('/') ? filter : `/api/admin/${filter}`) }),
    routes: out,
    legend: 'body: field:type, * = required. describe_admin_api_route gives the full schema.',
  }
}

/** Full contract of the routes at a path (a {param} template or a concrete path), optionally one method. */
export function describeRoutes(method: string, rawPath: string) {
  const m = method.trim().toUpperCase()
  const want = cleanPath(rawPath)
  const norm = (p: string) => p.replace(/\{[^}]*\}/g, '{}')
  let hits = want.includes('{') ? routes().filter(r => norm(r.path) === norm(want)) : []
  if (!hits.length) {
    const served = routes().filter(r => r.re.test(want))
    const file = served.sort(byRank)[0]?.path
    hits = served.filter(r => r.path === file)
  }
  const pick = hits.filter(r => !m || r.method === (m === 'HEAD' ? 'GET' : m)).sort(byPath)
  if (!pick.length) {
    return {
      found: false,
      error: hits.length ? `${hits[0].path} has no ${m}; it accepts ${hits.map(r => r.method).join(', ')}.` : `No admin API route matches ${want}.`,
      closest: closestRoutes(m || 'GET', want),
    }
  }
  return {
    found: true,
    routes: pick.map(r => ({
      method: r.method,
      path: r.path,
      ...(r.summary ? { summary: r.summary } : {}),
      scope: r.scope,
      pathParams: r.pathParams.map(p => p.name),
      query: r.queryParams ?? r.query.map(name => ({ name })),
      ...(r.noBody ? { body: 'none (send no body)' } : {}),
      ...(!r.noBody && r.method !== 'GET' ? bodyDetail(r) : {}),
    })),
  }
}

function bodyDetail(r: Route) {
  if (multipartOnly(r)) return { body: r.body, bodyContentType: 'multipart/form-data', note: 'File upload; call_admin_api sends JSON and cannot call it.' }
  if (r.bodyUnknown || r.body?.raw) return { body: null, note: `Body not known statically${r.body?.description ? ` (${r.body.description})` : ''}.` }
  if (!r.body) return { body: 'none (send no body)' }
  return {
    body: jsonBody(r),
    ...(r.bodySource === 'inferred' ? { note: 'Inferred from the handler: fields can be missing or loosely typed.' } : {}),
  }
}
