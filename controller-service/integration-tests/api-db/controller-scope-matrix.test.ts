// @vitest-environment node
//
// Controller scope matrix (jeffi_test): every controller API route, for every area scope, through the REAL handlers
// and real controller sessions (createControllerSession, a controller_users member holding ONLY the scopes of the case).
// Cases are generated from the route files on disk and apiArea(), so a new route is covered without editing this file.
//   - no session: 401. An unrelated scope: 403. A mutating route with only <area>:read: 403 (the refusal comes before any work,
//     so a route that skips its gate would run for real: the static check below fails first).
//   - <area>:read opens every GET read route (not 401, not the controller's 403); <area>:write implies read.
//   - Mutating routes are not run with their write scope (they act on real services and data): the same requireController
//     call every handler makes first is proven for their exact path + method, with and without a fresh step-up.
//   - access:approve is proven on the grants route; infrastructure writes need a fresh step-up.
// Skipped on purpose (positive run only): GET routes that call a provider, k8s or another service (SKIP_POSITIVE).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'
import { ALL_SCOPES, CONTROLLER_AREAS, CONTROLLER_ROLES, apiArea, isReadMethod, lockedScopes, scopeFor, type ControllerArea, type ControllerScope } from '@/lib/controller-auth/roles'

const API_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src/app/api')
const UUID = '00000000-0000-4000-a000-0000000000f1'
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const
const GATE_MESSAGE = 'Your controller role does not include this.'

// [directory under src/app/api, URL prefix]
const GROUPS: Array<[string, string]> = [
  ['(admin)/admin/ecom', '/api/admin/ecom'],
  ['(controller)/controller/team', '/api/controller/team'],
  ['(controller)/controller/marketing/coupons', '/api/controller/marketing/coupons'],
]

interface Route {
  file: string
  url: string
  methods: string[]
  src: string
}

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (e.name === 'route.ts') out.push(p)
  }
  return out
}

function discover(): Route[] {
  const routes: Route[] = []
  for (const [dir, prefix] of GROUPS) {
    for (const file of walk(path.join(API_ROOT, dir))) {
      const src = fs.readFileSync(file, 'utf8')
      const found = new Set<string>()
      for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function|const)\s+(GET|POST|PUT|PATCH|DELETE)\b/g)) found.add(m[1])
      for (const m of src.matchAll(/export\s*\{([^}]*)\}/g)) for (const x of m[1].matchAll(/\bas\s+(GET|POST|PUT|PATCH|DELETE)\b/g)) found.add(x[1])
      const rel = path.relative(path.join(API_ROOT, dir), path.dirname(file)).split(path.sep).filter(Boolean)
      const segs = rel.map(s => (s.startsWith('[...') ? 'x' : s.startsWith('[') ? UUID : s))
      routes.push({ file, url: `${prefix}${segs.length ? '/' + segs.join('/') : ''}`, methods: METHODS.filter(m => found.has(m)), src })
    }
  }
  return routes.sort((a, b) => a.url.localeCompare(b.url))
}

// Every handler has one of these first, and each is requireController (or the controller-host refusal in front of authenticateAdmin).
// countryPricesGate and mergeGate make that refusal themselves (pinned in tests/lib/ecom-platform-guard.test.ts).
const GATE_RE = /controllerHostRefusal\(|requireAdminScope\(|ecomOverviewGet\(|ecomInsightsGet\(|outreachGuard\(|supportGate\(|requireInfrastructure\(|controllerRoute\(|requireController\(|countryPricesGate\(|mergeGate\(/

// GET routes the positive run skips: they call a provider, k8s or another service.
const SKIP_POSITIVE: Array<[RegExp, string]> = [
  [/\/numbers\/available$/, 'searches provider numbers (Twilio/AWS)'],
  [/\/messaging-senders\//, 'calls the messaging provider'],
  [/\/customers\/[^/]+\/messaging\//, 'proxies to messaging-service'],
  [/\/templates(\/|$)/, 'proxies to messaging-service'],
  [/\/google-ads$/, 'calls the Google Ads API'],
  [/\/kyc\/[^/]+\/(cert|doc)/, 'reads S3 objects'],
  [/\/compute$/, 'reads cluster capacity'],
  [/\/team\/connectors$/, 'reads connector status from env (checked with the team routes)'],
]
const skipReason = (url: string) => SKIP_POSITIVE.find(([re]) => re.test(url))?.[1] ?? null

// POSTs that only answer, storing and sending nothing: <area>:read is enough (the write-scope audit names each with its reason).
const onlyAnswers = (url: string) => /\/support\/people\/[^/]+\/translate$/.test(url)

const asRequest = async (method: string, url: string, sid?: string, body?: unknown) => {
  const { NextRequest } = await import('next/server')
  const headers: Record<string, string> = { 'x-forwarded-host': 'controller.localhost' }
  if (sid) headers.cookie = `controller_sid=${sid}`
  if (body !== undefined) headers['content-type'] = 'application/json'
  return new NextRequest(`http://controller.localhost${url}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined })
}

const ROUTES = discover()
const rwRoutes = ROUTES.flatMap(r => r.methods.map(method => ({ ...r, method, area: apiArea(r.url) as ControllerArea | null })))

// An unrelated scope: never the route's own area.
const unrelatedTo = (area: ControllerArea | null): ControllerScope => (area === 'audit' ? 'numbers:read' : 'audit:read')

describe('controller API routes (static)', () => {
  it('finds the route files', () => {
    expect(ROUTES.length).toBeGreaterThan(80)
    expect(rwRoutes.length).toBeGreaterThan(100)
  })

  it('every controller API handler gates itself', () => {
    const bare = ROUTES.filter(r => !GATE_RE.test(r.src)).map(r => r.url)
    expect(bare).toEqual([])
  })

  it('no route is left to the old store-admin check alone on the controller host', () => {
    // authenticateAdmin without the controller refusal in front would answer 401 (not 403) and skip the step-up.
    const old = ROUTES.filter(r => /authenticateAdmin\(/.test(r.src) && !/controllerHostRefusal\(/.test(r.src)).map(r => r.url)
    expect(old).toEqual([])
  })

  it('every route maps to a controller area (none falls to an unmapped platform area by accident)', () => {
    const platform = rwRoutes.filter(r => r.area === 'platform').map(r => `${r.method} ${r.url}`)
    // account-mode is administrator-only on purpose (a store's own Razorpay account); nothing else may need platform.
    expect(platform.every(p => p.includes('/account-mode'))).toBe(true)
  })

  it('only reads are GET: a GET route never mutates (a mutation needs a :write scope)', () => {
    const risky = rwRoutes.filter(r => r.method === 'GET' && /\b(INSERT|UPDATE|DELETE)\b/.test(r.src.split(/export\s+(?:async\s+)?function\s+GET/)[1]?.split(/export\s+(?:async\s+)?function\s+(?:POST|PUT|PATCH|DELETE)/)[0] ?? ''))
    // Informational: read-modify GETs are listed here when one is added; today none is.
    expect(risky.map(r => r.url)).toEqual([])
  })
})

describe.skipIf(!API_DB_ENABLED)('controller scope matrix (real handlers, real controller sessions)', { timeout: 60_000 }, () => {
  const tag = uniqueSuffix()
  const members: string[] = []
  const sessions = new Map<string, string>()
  let db: typeof import('@/lib/shared/db')
  let sessionsMod: typeof import('@/lib/controller-auth/sessions')
  const handlers = new Map<string, Record<string, (req: any, ctx?: any) => Promise<Response>>>()

  // A member whose custom scopes are exactly `scopes` (role 'viewer'), with a session; step-up fresh or never done.
  async function sidFor(scopes: ControllerScope[], stepUp = true): Promise<string> {
    const key = `${scopes.join(',')}|${stepUp}`
    const hit = sessions.get(key)
    if (hit) return hit
    const email = `matrix-${tag}-${members.length}@ctl-matrix.test`
    const row = await db.queryOne<{ id: string }>(
      `INSERT INTO controller_users (email, name, role, status, scopes, email_verified_at, totp_step_at, recovery_codes_at, terms_accepted_at, onboarded_at)
       VALUES ($1, 'Matrix', 'viewer', 'active', $2::jsonb, now(), now(), now(), now(), now()) RETURNING id::text`,
      [email, JSON.stringify(scopes)]
    )
    members.push(row!.id)
    const s = await sessionsMod.createControllerSession({ userId: row!.id, methods: ['totp'], stepUpMethod: stepUp ? 'totp' : null })
    sessions.set(key, s.sid)
    return s.sid
  }

  const handlerFor = async (r: Route, method: string) => {
    let mod = handlers.get(r.file)
    if (!mod) {
      mod = (await import(/* @vite-ignore */ r.file)) as Record<string, (req: any, ctx?: any) => Promise<Response>>
      handlers.set(r.file, mod)
    }
    return (req: any) => mod![method](req, { params: Promise.resolve(Object.fromEntries([...r.file.matchAll(/\[(?:\.\.\.)?(\w+)\]/g)].map(m => [m[1], m[0].startsWith('[...') ? ['x'] : UUID]))) })
  }

  // A refusal by the controller's gate, as opposed to whatever the handler itself answers afterwards.
  const gateRefused = async (res: Response) => {
    if (res.status === 401) return true
    if (res.status !== 403) return false
    const b = await res
      .clone()
      .json()
      .catch(() => ({}))
    return b?.error === GATE_MESSAGE || b?.step_up_required === true
  }

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    sessionsMod = await import('@/lib/controller-auth/sessions')
  })

  afterAll(async () => {
    if (members.length) {
      await db.query(`DELETE FROM controller_sessions WHERE user_id = ANY($1::uuid[])`, [members]).catch(() => {})
      await db.query(`DELETE FROM controller_users WHERE id = ANY($1::uuid[])`, [members]).catch(() => {})
    }
    await endPool()
  })

  describe('every route: 401 without a session, 403 with an unrelated scope', () => {
    for (const r of rwRoutes) {
      it(`${r.method} ${r.url}`, async () => {
        const call = await handlerFor(r, r.method)
        const anon = await call(await asRequest(r.method, r.url))
        expect(anon.status).toBe(401)
        const sid = await sidFor([unrelatedTo(r.area)])
        const other = await call(await asRequest(r.method, r.url, sid, isReadMethod(r.method) ? undefined : {}))
        expect(other.status).toBe(403)
        expect((await other.json()).error).toBe(GATE_MESSAGE)
      })
    }
  })

  describe('POSTs that only answer: :read is enough', () => {
    for (const r of rwRoutes.filter(x => x.method === 'POST' && onlyAnswers(x.url))) {
      it(`${r.method} ${r.url}`, async () => {
        const call = await handlerFor(r, r.method)
        const res = await call(await asRequest(r.method, r.url, await sidFor([`${r.area!}:read` as ControllerScope]), {}))
        expect(res.status).toBe(400)
      })
    }
  })

  describe('mutating routes: :read alone is refused', () => {
    for (const r of rwRoutes.filter(x => !isReadMethod(x.method) && x.area && !onlyAnswers(x.url))) {
      it(`${r.method} ${r.url} needs ${scopeFor(r.area!, r.method)}`, async () => {
        const call = await handlerFor(r, r.method)
        const sid = await sidFor([`${r.area!}:read` as ControllerScope])
        const res = await call(await asRequest(r.method, r.url, sid, {}))
        expect(res.status).toBe(403)
        expect((await res.json()).error).toBe(GATE_MESSAGE)
      })
    }
  })

  describe('read routes: <area>:read opens them (write implies read)', () => {
    for (const r of rwRoutes.filter(x => x.method === 'GET' && x.area)) {
      const skip = skipReason(r.url)
      it.skipIf(!!skip)(`GET ${r.url} with ${r.area}:read${skip ? ` (skipped: ${skip})` : ''}`, async () => {
        const call = await handlerFor(r, 'GET')
        for (const scope of [`${r.area}:read`, `${r.area}:write`] as ControllerScope[]) {
          const sid = await sidFor([scope])
          const res = await call(await asRequest('GET', r.url, sid))
          expect(await gateRefused(res), `${scope} refused: ${res.status}`).toBe(false)
        }
      })
    }
  })

  describe('mutating routes: the gate every handler runs first accepts <area>:write with a fresh step-up, and asks for one otherwise', () => {
    for (const r of rwRoutes.filter(x => !isReadMethod(x.method) && x.area)) {
      it(`${r.method} ${r.url}`, async () => {
        const { requireController } = await import('@/lib/controller-auth/gate')
        const write = `${r.area}:write` as ControllerScope
        const fresh = await requireController(await asRequest(r.method, r.url, await sidFor([write], true)))
        expect(fresh instanceof Response).toBe(false)
        const stale = await requireController(await asRequest(r.method, r.url, await sidFor([write], false)))
        expect(stale instanceof Response).toBe(true)
        const res = stale as Response
        expect(res.status).toBe(403)
        expect((await res.json()).step_up_required).toBe(true)
      })
    }
  })

  describe('infrastructure writes: a real handler, step-up then the work', () => {
    const url = `/api/admin/ecom/infrastructure/jobs/${UUID}/retry`
    const route = () => ROUTES.find(x => x.url === url)!
    it('infrastructure:write without a fresh step-up asks for one', async () => {
      const call = await handlerFor(route(), 'POST')
      const res = await call(await asRequest('POST', url, await sidFor(['infrastructure:write'], false), {}))
      expect(res.status).toBe(403)
      expect((await res.json()).step_up_required).toBe(true)
    })
    it('with a fresh step-up the handler runs (unknown job: 404)', async () => {
      const call = await handlerFor(route(), 'POST')
      const res = await call(await asRequest('POST', url, await sidFor(['infrastructure:write'], true), {}))
      expect(res.status).toBe(404)
    })
    it('infrastructure:read cannot retry', async () => {
      const call = await handlerFor(route(), 'POST')
      const res = await call(await asRequest('POST', url, await sidFor(['infrastructure:read'], true), {}))
      expect(res.status).toBe(403)
    })
  })

  describe('access:approve', () => {
    const url = `/api/controller/team/grants/${UUID}`
    const route = () => ROUTES.find(x => x.url === url)!
    it('team:write alone cannot approve cloud access', async () => {
      const call = await handlerFor(route(), 'PATCH')
      const res = await call(await asRequest('PATCH', url, await sidFor(['team:write'], true), { action: 'approve' }))
      expect(res.status).toBe(403)
      expect((await res.json()).error).toMatch(/administrator approves/)
    })
    it('access:approve with team:write reaches the grant (unknown grant: 404)', async () => {
      const call = await handlerFor(route(), 'PATCH')
      const res = await call(await asRequest('PATCH', url, await sidFor(['team:write', 'access:approve'], true), { action: 'approve' }))
      expect(res.status).toBe(404)
    })
    it('access:approve without team:write is refused at the gate', async () => {
      const call = await handlerFor(route(), 'PATCH')
      const res = await call(await asRequest('PATCH', url, await sidFor(['access:approve'], true), { action: 'approve' }))
      expect(res.status).toBe(403)
      expect((await res.json()).error).toBe(GATE_MESSAGE)
    })
  })

  describe('self routes: any active member, whatever their scopes', () => {
    it('GET /api/controller/profile and /search answer a member with no area scope; 401 without a session', async () => {
      const profile = await import('@controller/app/api/(controller)/controller/profile/route')
      const search = await import('@controller/app/api/(controller)/controller/search/route')
      expect((await profile.GET(await asRequest('GET', '/api/controller/profile'))).status).toBe(401)
      const sid = await sidFor(['overview:read'])
      expect((await profile.GET(await asRequest('GET', '/api/controller/profile', sid))).status).toBe(200)
      expect((await search.GET(await asRequest('GET', '/api/controller/search?q=a', sid))).status).toBe(200)
    })
  })

  describe('every scope has a case', () => {
    // Areas with no route in GROUPS are proven through the gate on a path they own.
    const SEAM_PATHS: Partial<Record<ControllerArea, string>> = {
      audit: '/api/admin/filters/platform.audit/values',
      providers: '/api/admin/settings/providers',
    }

    it('apiArea + scopeFor give each route the scope the matrix granted', () => {
      for (const r of rwRoutes) expect(r.area && scopeFor(r.area, r.method)).toMatch(/^[a-z]+:(read|write)$/)
    })

    it('every scope in the catalog is exercised by a route, a seam path, or the access:approve cases', async () => {
      const exercised = new Set<string>(['access:approve'])
      for (const r of rwRoutes) if (r.area) exercised.add(scopeFor(r.area, r.method))
      const { requireController } = await import('@/lib/controller-auth/gate')
      for (const area of CONTROLLER_AREAS) {
        for (const kind of ['read', 'write'] as const) {
          const scope = `${area}:${kind}` as ControllerScope
          if (exercised.has(scope)) continue
          // No route uses it: the member holding exactly this scope still passes the gate on the area's own path (or has no API at all).
          const seam = SEAM_PATHS[area]
          // overview (a server-rendered page, no API) and platform:read (only account-mode, a write) have no route: the page test covers overview.
          if (!seam) continue
          const method = kind === 'read' ? 'GET' : 'POST'
          expect(apiArea(seam)).toBe(area)
          const res = await requireController(await asRequest(method, seam, await sidFor([scope], true)))
          expect(res instanceof Response, scope).toBe(false)
          const none = await requireController(await asRequest(method, seam, await sidFor([unrelatedTo(area)], true)))
          expect(none instanceof Response && none.status, scope).toBe(403)
          exercised.add(scope)
        }
      }
      // Scopes every role keeps (the Team hub): no member lacks them, so there is no 403 to prove. A member granted only an
      // unrelated scope still passes the gate with them.
      for (const scope of ALL_SCOPES.filter(s => CONTROLLER_ROLES.every(role => lockedScopes(role).includes(s)))) {
        const area = scope.split(':')[0] as ControllerArea
        const req = await asRequest(scope.endsWith(':read') ? 'GET' : 'POST', '/api/controller/team-hub', await sidFor([unrelatedTo(area)], true))
        expect((await requireController(req, scope)) instanceof Response, scope).toBe(false)
        exercised.add(scope)
      }
      const missing = ALL_SCOPES.filter(s => !exercised.has(s) && !s.startsWith('overview:') && !s.startsWith('platform:'))
      expect(missing).toEqual([])
    })
  })
})
