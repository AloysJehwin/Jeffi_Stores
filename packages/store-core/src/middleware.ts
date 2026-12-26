import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { verifyToken, verifyBusinessToken } from './lib/auth/jwt'
import { isPassiveAdminRequest } from './lib/auth/passive-admin-paths'
import { getScopeForPath, hasScope, isPlanLocked, isPlatformAdmin } from './lib/auth/scopes'
import { applyRateLimit } from './lib/shared/rate-limit'
import { imgHostHome, smsLinkCode, SMS_LINK_REQUEST_HEADER } from './lib/shared/sms-links'
import { extractSessionSignals } from './lib/auth/session-signals-request'
import { resolveTenantFromHost, appFromHost, slugFromHost, formsHostForSlug } from './lib/tenant-registry'
import { documentHostForSlug } from './lib/tenancy/forms-host'
import { currentApp, pinnedHost, servesRequest } from './lib/service-routing'
import { runWithTenantContext } from './lib/tenancy/tenant-context'
import { adminCookieNameForHost } from './lib/auth/admin-cookie'
import { isTenantAdminHost, isControllerHost } from './lib/tenancy/admin-host'
import { controllerPathFor, controllerHostFor } from './lib/tenancy/controller-paths'
import { controllerApiVerdict, controllerLoginUrl, controllerPageRefusal } from './lib/auth/controller-access'
import { ROOT_DOMAIN } from './lib/tenant-registry/shared'
import { bindingGate } from './lib/auth/session-binding-gate'
import { adminReviewConfig, reviewApiAllowed, reviewPageAllowed, REVIEW_HOME } from './lib/auth/admin-review'
import { currentTraceId } from './lib/shared/otel'
import { clientCertFromProxy, TRAEFIK_CERT_HEADER, TRAEFIK_CERT_INFO_HEADER } from './lib/tenancy/edge-client-cert'
import { GATEWAY_HEADER } from '@jeffi/service-auth'
import type { PageKey } from '@jeffi/site-blocks'
import { LOCALE_HEADER, PATH_HEADER, isLocalizablePath } from '@jeffi/i18n'
import { storefrontLocale, type StorefrontLocale } from './lib/i18n/middleware-locale'
import { ecomLocale } from './lib/i18n/ecom-locale'
import { movedPage } from './lib/edge/moved-pages'
import { applyEdgeCache } from './lib/edge/page-cache'
import { originLockRefuses } from './lib/edge/origin-lock'
import { requestBodyLimit } from './lib/shared/upload-limits'

// Same rule as admin-principal's normaliseCertSerial (kept inline: that module is loaded lazily): lowercase hex, no leading zeros.
const normaliseCertSerial = (raw: string | null | undefined): string | null => {
  const s = (raw || '').trim()
  return s && /^[0-9a-fA-F]+$/.test(s) ? s.toLowerCase().replace(/^0+/, '') || '0' : null
}

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'X-XSS-Protection': '1; mode=block',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
  // Opt in to the Sec-CH-UA-Platform client hint so browsers send it on subsequent requests —
  // it's a STABLE signal in the session device-binding scorer (auth-sessions.ts).
  'Accept-CH': 'Sec-CH-UA-Platform',
}

function addSecurityHeaders(response: NextResponse): NextResponse {
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    response.headers.set(key, value)
  }
  return response
}

const PREVIEW_FRAME_ANCESTORS = `https://*.${process.env.PLATFORM_ROOT_DOMAIN || process.env.NEXT_PUBLIC_PLATFORM_ROOT_DOMAIN || 'jeffistores.in'}`
const LOCAL_FRAME_ANCESTORS = 'http://localhost:* http://*.localhost:*'
const isLocalHost = (host: string) => host === 'localhost' || host.endsWith('.localhost')

// The admin's homepage preview frames the store page with a signed `?preview=` token (the page
// verifies it; without one it renders live). Framing opens to the platform's hosts only, plus the local
// hosts in development or when the store itself is on a local host (a production build in CI).
function allowPreviewFraming(request: NextRequest, response: NextResponse) {
  if (!request.nextUrl.searchParams.has('preview') || request.nextUrl.pathname.startsWith('/api/')) return
  const host = (request.headers.get('host') || '').split(':')[0].toLowerCase()
  const local = process.env.NODE_ENV !== 'production' || isLocalHost(host)
  response.headers.delete('X-Frame-Options')
  response.headers.set('Content-Security-Policy', `frame-ancestors 'self' ${PREVIEW_FRAME_ANCESTORS}${local ? ` ${LOCAL_FRAME_ANCESTORS}` : ''}`)
}

// Build a redirect URL that ignores the internal Next listener port (3000).
// In prod the LB forwards to Next on :3000, so request.url carries that port
// and naive `new URL('/x', request.url)` would emit redirects to :3000.
function buildRedirectUrl(request: NextRequest, path: string): URL {
  const xfHost = request.headers.get('x-forwarded-host')
  const xfProto = request.headers.get('x-forwarded-proto')
  const rawHost = xfHost || request.headers.get('host') || request.nextUrl.host
  // Strip any :port suffix unless it's a well-known dev port (localhost only).
  const host = rawHost.replace(/:\d+$/, m => {
    return process.env.NODE_ENV === 'production' ? '' : m
  })
  const proto = xfProto || (process.env.NODE_ENV === 'production' ? 'https' : request.nextUrl.protocol.replace(':', ''))
  return new URL(path, `${proto}://${host}`)
}

// x-forwarded-host selects the tenant, so a forged one would target another tenant's DB.
// nginx overwrites it on every proxy block; this is the second layer for anything that
// reaches Next directly. Trusted only when the edge secret matches, or (when none is
// configured) when it agrees with Host on the resolved tenant slug.
function resolveTrustedHost(request: NextRequest): string {
  const raw = request.headers.get('host') || request.nextUrl.hostname || ''
  const fwd = request.headers.get('x-forwarded-host')
  if (!fwd) return raw
  const secret = process.env.EDGE_PROXY_SECRET
  if (secret) return request.headers.get('x-edge-secret') === secret ? fwd : raw
  // A Server Action redirect is re-fetched by Next from its own origin (localhost) with the browser's host forwarded.
  if (process.env.NODE_ENV !== 'production' && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(raw)) return fwd
  if (!raw) return fwd
  const a = slugFromHost(fwd)
  const b = slugFromHost(raw)
  if (a.slug === b.slug && a.isCustomDomain === b.isCustomDomain) return fwd
  console.warn(`[middleware] rejecting x-forwarded-host "${fwd}" (Host "${raw}" resolves differently)`)
  return raw
}

function isMobileUA(ua: string | null): boolean {
  if (!ua) return false
  return /android|iphone|ipad|ipod|mobile|blackberry|iemobile|opera mini/i.test(ua)
}

function isAdminWritePath(pathname: string): boolean {
  return /\/admin\/(products|categories|brands|coupons|review-forms|suppliers|inventory\/po|mailer|marketing\/messaging|campaigns|service-accounts|team)\/(?:(?:add|new)(?:\/|$)|(?:[^/]+\/)?edit(?:\/|$))/i.test(
    pathname
  )
}

// Add / new / edit form pages: a read-only member (the area's :read but not its :write) is sent to the record's view
// or the list instead of a form they could not save.
function formPageNeedsWrite(pathname: string, scope: string | null): string | null {
  if (!scope?.endsWith(':read') || !/^\/admin\/(?:[^/]+\/)+(?:add|new|edit)(?:\/|$)/i.test(pathname)) return null
  return scope.replace(/:read$/, ':write')
}

// Derive the parent URL to bounce a mobile user to from a write page.
// id-first edit (`/<area>/<id>/edit`) → the record's read-only `/view` (mobile-safe);
// add / new / verb-first `edit/<id>` → the list.
function adminWritePathParent(pathname: string): string {
  const idFirst = pathname.replace(/\/([^/]+)\/edit$/i, '/$1/view')
  if (idFirst !== pathname) return idFirst
  return pathname.replace(/\/(add|new|edit(\/[^?]*)?)$/i, '')
}

// Storefront pages that stand in for a Site Builder page the store has not made (/contact → Support). Sent from here
// so they arrive as a real 307: the page's own redirect() reaches the browser as a 200 with a client refresh, because
// the root layout has streamed by the time it throws. The page keeps its redirect() as the fallback.
const SITE_PAGE_REDIRECTS: Record<string, { page: PageKey; to: string }> = {
  '/contact': { page: 'contact', to: '/support' },
  '/return-policy': { page: 'returns', to: '/legal/return-refund-policy' },
}

/** Whether the store has a published Site Builder page for this browser's layout (what loadSitePage will find). */
async function hasPublishedSitePage(page: PageKey, ua: string | null): Promise<boolean> {
  const { siteBuilderEnabled, getPublishedPage } = await import('./lib/site/store')
  if (!(await siteBuilderEnabled())) return false
  const { surfaceForUA } = await import('./lib/catalog/web-surface')
  const surface = surfaceForUA(ua)
  const ref = { audience: 'store' as const, page, surface: surface === 'web' ? ('web' as const) : ('web_mobile' as const), slug: '' }
  if (await getPublishedPage(ref)) return true
  return ref.surface === 'web_mobile' && !!(await getPublishedPage({ ...ref, surface: 'web' }))
}

// public/ static files (screenshots, logos, fonts …) must be served as-is on EVERY host.
// The host branches below rewrite unknown paths into /ecom, /forms, /business, etc., which would
// turn /screenshots/foo.png into /ecom/screenshots/foo.png (404). The matcher already skips the
// _next and well-known icon paths; this catches everything else in public/ by file extension.
// Controller OAuth returns: Google comes back cross-site without the SameSite=Strict cookie, so these GETs only check
// the signed state and hand the code to the member's tab; the POST that finishes each one is gated as usual.
const CONTROLLER_OAUTH_RETURNS = new Set(['/api/controller/team-hub/google/callback', '/api/controller/marketing/google-ads/callback'])

// The installable admin's manifest, service worker, icons and offline page: public on an admin host (the browser
// re-fetches them in the background, signed out too) and they hold only the store's name and icon. The mTLS check
// above has already run; no session is read or touched here.
const ADMIN_PWA_PATH_RE = /^\/(?:app\.webmanifest|sw\.js|offline|app-icon\/(?:192|512|maskable))$/

const STATIC_ASSET_RE = /\.(?:png|jpe?g|gif|svg|webp|avif|ico|bmp|woff2?|ttf|otf|eot|mp4|webm|pdf)$/i

// On a vault host these must reach the authenticated vault branch, never the static passthrough.
const VAULT_BLOCKED_STATIC_RE = /\.(?:mp4|webm|pdf)$/i

function bodyTooLarge(limit: number) {
  const mb = Math.floor(limit / (1024 * 1024))
  return addSecurityHeaders(NextResponse.json({ error: `Uploads can be up to ${mb} MB in total`, code: 'body_too_large' }, { status: 413 }))
}

// Reads without keeping: joining the chunks would cost the body's size once more.
async function drain(body: ReadableStream<Uint8Array>): Promise<number> {
  let bytes = 0
  try {
    const reader = body.getReader()
    for (let r = await reader.read(); !r.done; r = await reader.read()) bytes += r.value.byteLength
  } catch {}
  return bytes
}

// Every response carries the request's trace id: quote it to find the request's logs/trace in Coroot.
export async function middleware(request: NextRequest) {
  // First, before any lookup: a fronted host reached round the edge. The matcher skips static files and /_next/image.
  if (originLockRefuses(request.headers)) {
    return new NextResponse('Forbidden', { status: 403, headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' } })
  }
  // Storefront language prefix: everything below sees the path without it.
  const trusted = pinnedHost(resolveTrustedHost(request))
  const storefront = await storefrontLocale(request, trusted)
  // The ecom marketing site has prefixes of its own (ecom-locale.ts).
  const i18n = storefront ?? ecomLocale(request, trusted)
  if (i18n?.redirectTo) {
    const redirect = NextResponse.redirect(buildRedirectUrl(request, i18n.redirectTo), 307)
    redirect.headers.set('Cache-Control', 'no-store')
    redirect.headers.set('Vary', 'Cookie')
    return addSecurityHeaders(redirect)
  }
  const routed = i18n?.request ?? request
  // Next cuts a body it cannot hold and still calls the route, so an oversize one is refused here.
  const bodyLimit = requestBodyLimit(routed.nextUrl.pathname)
  if (Number(request.headers.get('content-length')) > bodyLimit) return bodyTooLarge(bodyLimit)
  const handled = await handle(routed, i18n)
  // Before finish(): that turns a prefixed pass-through into a rewrite. Only storefront hosts take the edge cache.
  if (handled) applyEdgeCache(routed, handled, storefront !== null)
  const response = i18n && handled ? i18n.finish(handled) : handled
  // Next hands the route its copy of the body before the upload ends (finalize() not awaited), so bytes arriving
  // in between are lost. Reading our copy to the end makes the route's copy complete before we return.
  // A body sent without Content-Length is measured on the way.
  if (request.body && !request.bodyUsed && (await drain(request.body)) > bodyLimit) return bodyTooLarge(bodyLimit)
  const traceId = currentTraceId()
  if (traceId && response) response.headers.set('x-trace-id', traceId)
  if (response) allowPreviewFraming(routed, response)
  if (response) allowDeviceAccess(routed, response)
  return response
}

// Camera and microphone stay off except on screens that scan or record: the admin (barcode scanning, WhatsApp
// voice notes) and /staff. Every admin page gets them, as client-side navigation keeps the first page's policy.
function allowDeviceAccess(request: NextRequest, response: NextResponse) {
  if (!response.headers.has('Permissions-Policy')) return
  const { pathname } = request.nextUrl
  if (pathname.startsWith('/api/')) return
  const under = (base: string) => pathname === base || pathname.startsWith(`${base}/`)
  const onAdmin = under('/admin') || appFromHost(pinnedHost(resolveTrustedHost(request))) === 'admin'
  if (onAdmin || under('/staff')) response.headers.set('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()')
}

async function handle(request: NextRequest, i18n: StorefrontLocale | null) {
  const hostname = pinnedHost(resolveTrustedHost(request))
  const pathname = request.nextUrl.pathname

  // A router prefetch never needs an API route: a <Link> to a download made the server build one file per
  // visible row and stalled the pod. 204 costs nothing; a real click still reaches the route.
  if (pathname.startsWith('/api/') && request.headers.get('next-router-prefetch')) return new NextResponse(null, { status: 204 })

  // public.<domain> and public-{slug}.<domain> are served by public-api-service, not this app. In production
  // Traefik routes the hosts there; in dev the Next server proxies so public[-slug].localhost:3000 just works.
  if (hostname === 'public.localhost' || hostname.startsWith('public.') || /^public-[a-z0-9-]+\./.test(hostname)) {
    if (process.env.NODE_ENV !== 'production') {
      const fwd = new Headers(request.headers)
      fwd.set('x-forwarded-host', hostname)
      return NextResponse.rewrite(new URL(pathname + request.nextUrl.search, process.env.PUBLIC_API_URL || 'http://localhost:3100'), { request: { headers: fwd } })
    }
    return new NextResponse('Not found', { status: 404 })
  }

  // img.<domain>: first-party short links. /<code> (WhatsApp buttons) and /JEFFIS/<code> (SMS, the DLT CTA prefix)
  // redirect to their destination; the bare /JEFFIS prefix goes to the platform site.
  if (hostname === 'img.localhost' || hostname.startsWith('img.')) {
    const sms = smsLinkCode(pathname)
    if (sms === '') return NextResponse.redirect(imgHostHome(hostname, request.nextUrl.port))
    const code = sms ?? pathname.slice(1)
    if (/^[A-Za-z0-9_-]{4,32}$/.test(code) || /^[A-Za-z0-9_-]{8,1500}\.[A-Za-z0-9_-]{16}$/.test(code)) {
      const headers = new Headers(request.headers)
      if (sms) headers.set(SMS_LINK_REQUEST_HEADER, '1')
      else headers.delete(SMS_LINK_REQUEST_HEADER)
      return NextResponse.rewrite(new URL(`/api/s/${code}`, request.url), { request: { headers } })
    }
    return new NextResponse('Not found', { status: 404 })
  }

  const hostApp = appFromHost(hostname)

  // Serve public/ assets directly regardless of host, before any tenant/host rewrite runs. Vault pages
  // and vault-host APIs never take this shortcut: it skips the x-tenant-* header stripping below.
  const vaultPath = pathname.startsWith('/vault/') || (hostApp === 'vault' && pathname.startsWith('/api/'))
  // ecom's share cards (/share/<card>.png) are drawn by a route, not files in public/.
  const ecomShare = hostname.startsWith('ecom.') && pathname.startsWith('/share/')
  if (
    STATIC_ASSET_RE.test(pathname) &&
    !vaultPath &&
    !ecomShare &&
    !(hostApp === 'vault' && VAULT_BLOCKED_STATIC_RE.test(pathname))
  ) {
    return NextResponse.next()
  }
  // Per-request device-binding signals: resolveSession revokes + rejects a cookie replayed
  // from a clearly different environment (>= 2 STABLE signals differ — see evaluateBinding).
  const reqSignals = extractSessionSignals(request)

  if (hostname.startsWith('www.jeffistores.in')) {
    const target = new URL(pathname + request.nextUrl.search, 'https://jeffistores.in')
    const res = NextResponse.redirect(target, 307)
    res.headers.set('Cache-Control', 'no-store, must-revalidate')
    res.headers.set('Clear-Site-Data', '"cache"')
    return res
  }

  const isAdminApiPath = pathname.startsWith('/api/admin')
  const rebind = bindingGate(request, hostname, hostApp)
  if (rebind) return addSecurityHeaders(rebind)
  const isAdminSubdomain = hostApp === 'admin'
  // admin-{slug}.<root>, or admin.<a store's bought domain>: tenant mTLS, never the platform admin.
  const isTenantAdminSubdomain = isAdminSubdomain && isTenantAdminHost(hostname)
  const isAdminPath = pathname === '/admin' || pathname.startsWith('/admin/')
  const adminCookie = adminCookieNameForHost(hostname)

  // /storefront/v4 and /failureinventory are Myntra's calls, rewritten to its webhook (storefront next.config).
  if (!isAdminApiPath && (pathname.startsWith('/api/') || pathname.startsWith('/storefront/v4/') || pathname === '/failureinventory/update')) {
    const limited = await applyRateLimit(request)
    if (limited) return limited
  }

  // Strip any inbound x-user-* / x-service-account-* headers that clients could forge.
  // Middleware sets these itself below after verifying the token — they must not arrive untouched.
  const proxyCert = clientCertFromProxy(request.headers)
  const stripped = new Headers(request.headers)
  stripped.delete('x-user-id')
  stripped.delete('x-username')
  // Only the URL prefix (or the visitor's cookie on API calls) says which language this request is in.
  stripped.delete(LOCALE_HEADER)
  stripped.delete(PATH_HEADER)
  if (i18n?.locale) stripped.set(LOCALE_HEADER, i18n.locale)
  if (i18n && isLocalizablePath(i18n.path)) stripped.set(PATH_HEADER, i18n.path)
  stripped.delete('x-user-role')
  stripped.delete('x-user-scopes')
  stripped.delete('x-service-account-id')
  stripped.delete('x-service-account-name')
  stripped.delete('x-service-account-scopes')
  stripped.delete('x-admin-principal')
  stripped.delete('x-controller-role')
  stripped.delete('x-plan-locked-scope')
  // The public gateway's signed principal: restored below only when it verifies for this store and host.
  stripped.delete(GATEWAY_HEADER)
  // Tenant forwarding headers are also client-forgeable — strip before we (maybe) set them.
  stripped.delete('x-tenant-id')
  stripped.delete('x-tenant-slug')
  // Live refresh (lib/live/feed.ts) leaves out what a read writes.
  stripped.set('x-request-method', request.method)
  // Client-cert headers are set by nginx from the TLS handshake; a client-supplied one
  // would otherwise let a caller assert its own mTLS identity.
  stripped.delete('x-client-cert')
  stripped.delete('x-client-cert-serial')
  stripped.delete('x-client-cert-cn')
  stripped.delete(TRAEFIK_CERT_HEADER)
  stripped.delete(TRAEFIK_CERT_INFO_HEADER)
  // A Site Builder preview token, handed to the root layout (which never sees search params) so the canvas shows the
  // draft's theme. Only ever taken from the URL; the layout verifies it before use.
  stripped.delete('x-site-preview')
  const previewToken = request.nextUrl.searchParams.get('preview')
  if (previewToken && previewToken.length < 2048) stripped.set('x-site-preview', previewToken)
  // With it, the canvas's layout (desktop or phone), so the draft's header and footer are the ones for that layout.
  stripped.delete('x-site-layout')
  const previewLayout = request.nextUrl.searchParams.get('layout')
  if (previewToken && (previewLayout === 'desktop' || previewLayout === 'mobile')) stripped.set('x-site-layout', previewLayout)
  // The edge proxy sets these from the TLS handshake on the platform admin host, so restore its
  // values after the strip — service-account mTLS auth reads them downstream.
  if (isAdminSubdomain && !isTenantAdminSubdomain) {
    if (proxyCert.serial) stripped.set('x-client-cert-serial', proxyCert.serial)
    if (proxyCert.commonName) stripped.set('x-client-cert-cn', proxyCert.commonName)
  }

  // Multi-tenant SaaS: resolve the tenant from the Host header (cached ~60s in-process).
  // Returns null for the platform's own hosts (jeffistores.in + app subdomains) and unknown
  // hosts → single-tenant behavior is unchanged. When a tenant IS resolved, forward it as
  // x-tenant-* so tenant-aware server code (getPool via TenantContext, S3, etc.) can scope.
  const tenant = await resolveTenantFromHost(hostname)
  if (tenant) {
    stripped.set('x-tenant-id', tenant.tenantId)
    stripped.set('x-tenant-slug', tenant.slug)
  } else {
    // A tenant-shaped host that resolves to nothing (unknown, suspended, still provisioning)
    // must not fall through to the platform store — that served flagship data on tenant hosts
    // and let an unknown slug probe for a login page.
    const parsed = slugFromHost(hostname)
    if (parsed.slug || parsed.isCustomDomain) {
      return addSecurityHeaders(
        new NextResponse('Not found', {
          status: 404,
          headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' },
        })
      )
    }
  }

  // A forged or foreign gateway header never reaches a route.
  const gatewayRaw = isAdminApiPath ? request.headers.get(GATEWAY_HEADER) : null
  let gatewayOk = false
  if (gatewayRaw) {
    const { verifiedGatewayClaims } = await import('./lib/auth/admin-principal')
    gatewayOk = !!verifiedGatewayClaims(request, tenant?.tenantId ?? null)
    if (gatewayOk) stripped.set(GATEWAY_HEADER, gatewayRaw)
  }

  // Each app answers only what routeFor sends it, and a store's pods only their own store.
  if (!servesRequest(currentApp(), { host: hostname, path: pathname, tenantSlug: tenant?.slug ?? null })) {
    return addSecurityHeaders(new NextResponse('Not found', { status: 404, headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' } }))
  }

  // The platform pages moved to controller.<root>; the old admin-host URLs answer 308 for one release.
  if (!tenant && !isTenantAdminSubdomain && !isControllerHost(hostname) && !hostname.startsWith('ecom.') && !hostname.startsWith('certificate.') && request.method === 'GET' && !pathname.startsWith('/api/')) {
    const moved = controllerPathFor(pathname, request.nextUrl.search)
    const oldForm = pathname.startsWith('/admin/') || isAdminSubdomain
    if (moved && oldForm) {
      const target = buildRedirectUrl(request, moved)
      target.host = controllerHostFor(request.headers.get('x-forwarded-host') || request.headers.get('host') || hostname, ROOT_DOMAIN)
      return addSecurityHeaders(NextResponse.redirect(target, 308))
    }
  }

  // Bare NextResponse.next() drops x-tenant-slug, and db.ts then serves the platform pool.
  const passThrough = (extra?: Record<string, string>) => {
    if (extra) for (const [k, v] of Object.entries(extra)) stripped.set(k, v)
    return NextResponse.next({ request: { headers: stripped } })
  }

  // Sessions and admins live in each tenant's OWN database, so every session lookup below
  // must run against that DB. Unwrapped, they all resolve against the platform pool.
  const inTenant = <T>(fn: () => Promise<T>): Promise<T> => (tenant ? runWithTenantContext(tenant, fn) : fn())

  // A review sign-in (lib/auth/admin-review.ts) reaches only its listed APIs, on every host the shared cookie travels
  // to and whatever the gate mode. A pure lookup: no signals, no activity touch.
  const isReviewToken = async (token: string | undefined) =>
    !!token && !!adminReviewConfig() && !!(await inTenant(() => verifyToken(token, null, { touch: false })))?.review
  const reviewRefusal = () => addSecurityHeaders(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
  if (pathname.startsWith('/api/') && adminReviewConfig() && !reviewApiAllowed(pathname, request.method)) {
    // Both credentials: a route may read the cookie while the header holds something else.
    const bearer = request.headers.get('authorization')?.match(/^bearer (.+)$/i)?.[1]
    if ((await isReviewToken(request.cookies.get(adminCookie)?.value)) || (await isReviewToken(bearer))) return reviewRefusal()
  }

  // Defence in depth behind the per-tenant DB: a session must have been minted for exactly
  // the tenant addressed by this host. Cookies are NOT cleared — admin_sid is shared across
  // *.jeffistores.in, so deleting it here would sign the operator out of the platform admin.
  if (tenant) {
    const anySid =
      request.cookies.get(adminCookie)?.value ||
      request.cookies.get('user_sid')?.value ||
      request.cookies.get('business_sid')?.value
    if (anySid) {
      const sess = await inTenant(async () => {
        const { resolveSession } = await import('./lib/auth/auth-sessions')
        return resolveSession(anySid, reqSignals).catch(() => null)
      })
      if (sess && sess.tenantId !== tenant.tenantId) {
        return addSecurityHeaders(NextResponse.redirect(buildRedirectUrl(request, '/')))
      }
    }
  }

  // controller.<root>: the platform panel. Pages are served from /controller/*; /api/admin is gated below.
  // Its own identity (controller_users), host-only cookie (controller_sid) and sign-in page; store admins never sign in
  // here. Each member is held to their effective scopes (read live with the session), and any change needs a fresh step-up.
  const onController = isControllerHost(hostname)
  if (onController && !isAdminApiPath) {
    const ctlHost = request.headers.get('x-forwarded-host') || request.headers.get('host') || hostname
    const controllerSession = async () => {
      const { resolveControllerSession } = await import('./lib/controller-auth/sessions')
      const s = await resolveControllerSession(request.cookies.get(adminCookie)?.value, reqSignals, { touch: !isPassiveAdminRequest(pathname, request.method) }).catch(() => null)
      // The session is bound to the platform certificate it signed in with.
      const certCN = proxyCert.commonName || ''
      if (s && certCN && !certCN.includes(' ') && s.certCN !== certCN) return null
      // ...and to its serial, when it recorded one (a re-issued certificate has a new serial under the same CN).
      const serial = normaliseCertSerial(proxyCert.serial)
      return s && serial && s.certSerial && s.certSerial !== serial ? null : s
    }
    const ctlHeaders = (s: { userId: string; email: string; name: string | null; role: string }) => {
      stripped.set('x-user-id', s.userId)
      stripped.set('x-username', s.name || s.email)
      // Pages written for the admin API check for a platform administrator; the controller role is the real one.
      stripped.set('x-user-role', 'administrator')
      stripped.set('x-user-scopes', '[]')
      stripped.set('x-controller-role', s.role)
      if (proxyCert.serial) stripped.set('x-client-cert-serial', proxyCert.serial)
      if (proxyCert.commonName) stripped.set('x-client-cert-cn', proxyCert.commonName)
    }
    if (pathname.startsWith('/api/')) {
      if (pathname.startsWith('/api/controller/auth/')) {
        const limited = await applyRateLimit(request)
        if (limited) return limited
        if (proxyCert.serial) stripped.set('x-client-cert-serial', proxyCert.serial)
        if (proxyCert.commonName) stripped.set('x-client-cert-cn', proxyCert.commonName)
        return addSecurityHeaders(passThrough())
      }
      // Google returns cross-site without the SameSite=Strict cookie: this GET only checks the signed state and hands the
      // code to the member's tab in the URL fragment; the POST that finishes the sign-in is gated as usual.
      if (CONTROLLER_OAUTH_RETURNS.has(pathname) && request.method === 'GET') return addSecurityHeaders(passThrough())
      if (pathname.startsWith('/api/controller/')) {
        const s = await controllerSession()
        if (!s) return addSecurityHeaders(NextResponse.json({ error: 'Sign in to the controller.' }, { status: 401 }))
        const { actorOf, controllerStepUpVerdict } = await import('./lib/controller-auth/gate')
        const v = controllerApiVerdict({ kind: 'session', controller: actorOf(s) }, pathname, request.method)
        if (v) return addSecurityHeaders(NextResponse.json({ error: v.error }, { status: v.status }))
        const step = await controllerStepUpVerdict(s, request.method, ctlHost)
        if (step) return addSecurityHeaders(NextResponse.json(step.body, { status: step.status }))
        ctlHeaders(s)
        return addSecurityHeaders(passThrough())
      }
      return addSecurityHeaders(passThrough())
    }
    if (pathname === '/legal' || pathname.startsWith('/legal/')) return addSecurityHeaders(passThrough())
    const toLogin = () => addSecurityHeaders(NextResponse.redirect(buildRedirectUrl(request, controllerLoginUrl(pathname + request.nextUrl.search))))
    if (pathname === '/admin/login') return addSecurityHeaders(NextResponse.redirect(buildRedirectUrl(request, '/login')))
    const session = await controllerSession()
    if (pathname === '/login') {
      if (session) {
        const { homeFor } = await import('./lib/controller-auth/roles')
        return addSecurityHeaders(NextResponse.redirect(buildRedirectUrl(request, homeFor(session))))
      }
      stripped.set('x-pathname', pathname)
      if (proxyCert.serial) stripped.set('x-client-cert-serial', proxyCert.serial)
      if (proxyCert.commonName) stripped.set('x-client-cert-cn', proxyCert.commonName)
      return addSecurityHeaders(NextResponse.rewrite(new URL(`/controller-login${request.nextUrl.search}`, request.url), { request: { headers: stripped } }))
    }
    if (!session) return toLogin()
    ctlHeaders(session)
    stripped.set('x-pathname', pathname)
    // A page outside the member's scopes shows the no-access page (the nav already hides it).
    const target = controllerPageRefusal(session, pathname) ? '/no-access' : pathname
    return addSecurityHeaders(
      NextResponse.rewrite(new URL(`/controller${target === '/' ? '' : target}${target === pathname ? request.nextUrl.search : ''}`, request.url), { request: { headers: stripped } })
    )
  }

  if (hostname.startsWith('certificate.')) {
    // Admin certificate portal (certificate.jeffistores.in). Non-mTLS host: people arrive here
    // BECAUSE they don't yet hold a cert. Public: sign-in (/). Protected: the cert list/download,
    // gated on the portal cookie (a signed JWT of the verified Google email). API under /api/certportal.
    if (pathname.startsWith('/api/')) return addSecurityHeaders(passThrough())
    if (pathname === '/legal' || pathname.startsWith('/legal/')) return addSecurityHeaders(passThrough())
    const PORTAL_PROTECTED = ['/certs']
    if (PORTAL_PROTECTED.some(p => pathname === p || pathname.startsWith(p + '/'))) {
      const portalTok = request.cookies.get('cert_portal')?.value
      const { verifyPortalToken } = await import('./lib/auth/portal-session')
      const session = await verifyPortalToken(portalTok).catch(() => null)
      if (!session) {
        const res = NextResponse.redirect(new URL('/', request.url))
        res.cookies.delete('cert_portal')
        return addSecurityHeaders(res)
      }
    }
    const slug = pathname === '/' ? '' : pathname
    stripped.set('x-pathname', pathname)
    return addSecurityHeaders(
      NextResponse.rewrite(new URL(`/certportal${slug}${request.nextUrl.search}`, request.url), {
        request: { headers: stripped },
      })
    )
  }

  if (hostname.startsWith('ecom.')) {
    // SaaS control plane (ecom.jeffistores.in). Public: marketing (/), /signin, /signup.
    // Protected (owner session required): /onboard, /dashboard. API under /api/ecom.
    if (pathname.startsWith('/api/')) return addSecurityHeaders(passThrough())
    // A /ecom-prefixed link (the UPI return URL) would otherwise be rewritten to /ecom/ecom/… and 404.
    if (pathname === '/ecom' || pathname.startsWith('/ecom/')) {
      return NextResponse.redirect(buildRedirectUrl(request, (pathname.replace(/^\/ecom/, '') || '/') + request.nextUrl.search), 308)
    }
    // Shared platform legal pages (/legal/*) render as-is on the ecom host too — the
    // onboarding legals-consent links here — so don't rewrite them into /ecom/legal (404).
    if (pathname === '/legal' || pathname.startsWith('/legal/')) return addSecurityHeaders(passThrough())
    const OWNER_PROTECTED = ['/onboard', '/dashboard']
    if (OWNER_PROTECTED.some(p => pathname === p || pathname.startsWith(p + '/'))) {
      const ownerSid = request.cookies.get('owner_sid')?.value
      if (!ownerSid) {
        return addSecurityHeaders(NextResponse.redirect(new URL('/signin', request.url)))
      }
      const { resolveOwnerSession } = await import('./lib/auth/owner-session')
      const owner = await resolveOwnerSession(ownerSid, reqSignals).catch(() => null)
      if (!owner) {
        const res = NextResponse.redirect(new URL('/signin', request.url))
        res.cookies.delete('owner_sid')
        return addSecurityHeaders(res)
      }
    }
    const slug = pathname === '/' ? '' : pathname
    // Forward the real path so the ecom layout can hide its nav on auth pages.
    stripped.set('x-pathname', pathname)
    return addSecurityHeaders(
      NextResponse.rewrite(new URL(`/ecom${slug}${request.nextUrl.search}`, request.url), {
        request: { headers: stripped },
      })
    )
  }

  if (hostApp === 'forms') {
    if (pathname.startsWith('/api/')) {
      return addSecurityHeaders(passThrough())
    }
    const slug = pathname === '/' ? '' : pathname
    return addSecurityHeaders(
      NextResponse.rewrite(new URL(`/forms${slug}${request.nextUrl.search}`, request.url), {
        request: { headers: stripped },
      })
    )
  }

  // Legacy same-host links ({slug}.domain/invoice/<token>) — the pages moved to the document hosts.
  const legacyDoc = pathname.match(/^\/(invoice|quotation|purchaseorder)\/([0-9a-f-]{36})(\/pdf)?$/i)
  if (legacyDoc && !hostApp) {
    const slug = slugFromHost(hostname).slug
    const bare = hostname.split(':')[0]
    const isLocal = bare === 'localhost' || bare.endsWith('.localhost')
    const port = isLocal && request.nextUrl.port ? `:${request.nextUrl.port}` : ''
    const docHost = isLocal ? `${legacyDoc[1]}${slug ? `-${slug}` : ''}.localhost${port}` : documentHostForSlug(legacyDoc[1] as any, slug)
    return NextResponse.redirect(`${isLocal ? 'http' : 'https'}://${docHost}/${legacyDoc[2]}${legacyDoc[3] ?? ''}`, 308)
  }

  // invoice-/quotation-/purchaseorder-{slug} hosts are served by document-service. In production
  // Traefik routes the host there; in dev the Next server proxies so the .localhost hosts just work.
  if (hostApp === 'quotation' || hostApp === 'invoice' || hostApp === 'purchaseorder') {
    if (process.env.NODE_ENV !== 'production') {
      const target = new URL(`/t/${hostApp}${pathname}${request.nextUrl.search}`, process.env.DOCUMENTS_URL || 'http://localhost:3102')
      return NextResponse.rewrite(target, { request: { headers: new Headers({ ...Object.fromEntries(request.headers), 'x-forwarded-host': hostname }) } })
    }
    return new NextResponse('Not found', { status: 404 })
  }

  if (hostApp === 'business') {
    if (pathname.startsWith('/api/')) return addSecurityHeaders(passThrough())
    // Pages here have no /business prefix; a prefixed link (server-rendered, or from an email)
    // would otherwise be rewritten to /business/business/… and 404.
    const unprefixed = pathname.replace(/^\/business(?=\/|$)/, '') || '/'
    const portalPath = unprefixed === '/login' ? '/signin' : unprefixed
    if (portalPath !== pathname) {
      return NextResponse.redirect(buildRedirectUrl(request, portalPath + request.nextUrl.search), 308)
    }
    // Public pages on the subdomain (paths are /signin, /signup, /pending — no /business/ prefix)
    const PUBLIC_BUSINESS_SUBDOMAIN = ['/signin', '/signup', '/pending']
    const isPublicSubdomain = pathname === '/' || PUBLIC_BUSINESS_SUBDOMAIN.some(p => pathname.startsWith(p))
    if (!isPublicSubdomain) {
      const signinUrl = buildRedirectUrl(request, '/signin')
      signinUrl.searchParams.set('callbackUrl', pathname + request.nextUrl.search)
      const token = request.cookies.get('business_sid')?.value
      if (!token) {
        return NextResponse.redirect(signinUrl)
      }
      const payload = await inTenant(() => verifyBusinessToken(token, reqSignals))
      if (!payload) {
        const res = NextResponse.redirect(signinUrl)
        res.cookies.delete('business_sid')
        return res
      }
      if (payload.approvalStatus === 'pending') {
        return NextResponse.redirect(buildRedirectUrl(request, '/pending'))
      }
      if (payload.approvalStatus === 'rejected') {
        return NextResponse.redirect(buildRedirectUrl(request, '/signin?rejected=1'))
      }
    }
    const slug = pathname === '/' ? '' : pathname
    // The stripped headers carry x-tenant-slug; without them a store's business host read the flagship database.
    return addSecurityHeaders(
      NextResponse.rewrite(new URL(`/business${slug}${request.nextUrl.search}`, request.url), {
        request: { headers: stripped },
      })
    )
  }

  // The vault route group is only reachable through the vault host rewrite.
  if (hostApp !== 'vault' && (pathname === '/vault' || pathname.startsWith('/vault/'))) {
    return addSecurityHeaders(new NextResponse('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } }))
  }

  if (hostApp === 'vault') {
    if (pathname.startsWith('/api/')) return addSecurityHeaders(passThrough())
    const noindex = (res: NextResponse) => {
      res.headers.set('X-Robots-Tag', 'noindex, nofollow')
      res.headers.set('Cache-Control', 'no-store')
      return addSecurityHeaders(res)
    }
    if (pathname === '/') return noindex(NextResponse.redirect(buildRedirectUrl(request, '/library')))
    // /callback establishes the session, so it is the one path reachable without one.
    if (pathname !== '/callback') {
      const vaultSid = request.cookies.get('vault_sid')?.value
      const sess = vaultSid
        ? await inTenant(async () => {
            const { resolveVaultSid } = await import('./lib/vault/session')
            return resolveVaultSid(vaultSid, reqSignals).catch(() => null)
          })
        : null
      if (!sess || sess.tenantId !== (tenant?.tenantId ?? null)) {
        const { storeHostForSlug } = await import('./lib/tenancy/forms-host')
        const handoff = buildRedirectUrl(request, '/api/vault/handoff')
        handoff.hostname = tenant ? storeHostForSlug(tenant.slug) : hostname.split(':')[0].replace(/^vault\./, '')
        handoff.searchParams.set('target', pathname + request.nextUrl.search)
        // Per-browser state, echoed through the store and checked at /callback (login-CSRF guard).
        const state = (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, '')
        handoff.searchParams.set('state', state)
        const res = NextResponse.redirect(handoff)
        res.cookies.set('vault_state', state, {
          httpOnly: true,
          secure: process.env.NODE_ENV === 'production',
          sameSite: 'lax',
          path: '/',
          maxAge: 600,
        })
        if (sess) res.cookies.delete('vault_sid')
        return noindex(res)
      }
    }
    return noindex(
      NextResponse.rewrite(new URL(`/vault${pathname}${request.nextUrl.search}`, request.url), {
        request: { headers: stripped },
      })
    )
  }

  // Business portal auth — applies to /business/* paths (not subdomain, not API, not public pages)
  // Skip on admin subdomain: /business/* there gets rewritten to /admin/business/* by the block below
  if (!isAdminSubdomain && pathname.startsWith('/business/')) {
    if (pathname === '/business/login') {
      return NextResponse.redirect(buildRedirectUrl(request, '/business/signin' + request.nextUrl.search), 308)
    }
    const PUBLIC_BUSINESS = ['/business/signin', '/business/signup', '/business/pending']
    const isPublic = PUBLIC_BUSINESS.some(p => pathname.startsWith(p))
    if (!isPublic) {
      const token = request.cookies.get('business_sid')?.value
      if (!token) {
        const signinUrl = buildRedirectUrl(request, '/business/signin')
        signinUrl.searchParams.set('callbackUrl', pathname + request.nextUrl.search)
        return NextResponse.redirect(signinUrl)
      }
      const payload = await inTenant(() => verifyBusinessToken(token, reqSignals))
      if (!payload) {
        const signinUrl = buildRedirectUrl(request, '/business/signin')
        signinUrl.searchParams.set('callbackUrl', pathname + request.nextUrl.search)
        const res = NextResponse.redirect(signinUrl)
        res.cookies.delete('business_sid')
        return res
      }
      if (payload.approvalStatus === 'pending') {
        return NextResponse.redirect(buildRedirectUrl(request, '/business/pending'))
      }
      if (payload.approvalStatus === 'rejected') {
        return NextResponse.redirect(buildRedirectUrl(request, '/business/signin?rejected=1'))
      }
    }
  }

  if (pathname.startsWith('/forms/')) {
    const slug = pathname.replace('/forms/', '')
    return NextResponse.redirect(`https://${formsHostForSlug(tenant?.slug ?? null)}/${slug}`, 301)
  }

  // Tenant admin mTLS. admin.jeffistores.in is gated by nginx against the platform CA; nginx
  // cannot select a per-tenant CA from a regex server_name, so for admin-{slug} it passes the
  // cert through (optional_no_ca) and we verify against that tenant's own CA.
  //
  // This runs BEFORE the public-API allowlist below. Under it, the login and MFA endpoints
  // were reachable on a tenant admin host with no client certificate at all, and
  // check-session never saw the verified identity, so the panel reported "not detected"
  // however valid the cert was.
  // The public gateway authenticated a jfc_/jsa_ token instead (it is the edge for /v1/admin). The CLI's
  // device login starts with no credential at all; approving it needs a signed-in (cert-carrying) browser.
  const deviceLogin = pathname === '/api/admin/cli-auth/start' || pathname === '/api/admin/cli-auth/poll'
  if (isTenantAdminSubdomain && tenant && process.env.TENANT_MTLS_ENFORCED !== 'false' && !gatewayOk && !deviceLogin) {
    const { decodeClientCertHeader, verifyTenantClientCert } = await import('./lib/tenancy/tenant-mtls')
    const pem = decodeClientCertHeader(proxyCert.pem)
    const v = await verifyTenantClientCert(pem, tenant.tenantId).catch(
      (): Awaited<ReturnType<typeof verifyTenantClientCert>> => ({ ok: false, reason: 'malformed' })
    )
    if (!v.ok) {
      return addSecurityHeaders(
        new NextResponse('A client certificate is required to access this admin panel.', {
          status: 403,
          headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store', 'X-Mtls-Reason': v.reason ?? 'denied' },
        })
      )
    }
    stripped.set('x-client-cert-serial', v.serial ?? '')
    stripped.set('x-client-cert-cn', v.commonName ?? '')
  }

  // ADMIN_PRINCIPAL_GATE: 'log' (default) keeps today's pass-through for cert-carrying /api/admin calls and
  // logs what 'enforce' would refuse; 'enforce' gates every caller. Lazy: only admin API paths resolve.
  const gateEnforced = process.env.ADMIN_PRINCIPAL_GATE === 'enforce'
  const resolvePrincipal = () =>
    inTenant(async () => {
      const { resolveAdminPrincipal } = await import('./lib/auth/admin-principal')
      return resolveAdminPrincipal(request, {
        cookieName: adminCookie,
        signals: reqSignals,
        touch: !isPassiveAdminRequest(pathname, request.method),
        tenantId: tenant?.tenantId ?? null,
        // The serial the edge set (platform host) or middleware verified (tenant host); never a client copy.
        certSerial: stripped.get('x-client-cert-serial'),
        lookupOnly: true,
      }).catch(() => null)
    })
  // Log mode only resolves a sample of the calls it would merely log (ADMIN_PRINCIPAL_GATE_SAMPLE, default 5%).
  const sampleRate = Number(process.env.ADMIN_PRINCIPAL_GATE_SAMPLE ?? '0.05')
  const logSampled = () => Math.random() < (Number.isFinite(sampleRate) ? sampleRate : 0.05)
  const logGate = (v: { status: number; reason: string }, kind: string | null) =>
    console.warn(`[admin-gate] would deny ${JSON.stringify({ status: v.status, reason: v.reason, kind, method: request.method, path: pathname, host: hostname })}`)
  const hasBearer = /^bearer /i.test(request.headers.get('authorization') || '')

  const publicApiPaths = [
    '/api/admin/auth/email-otp/start',
    '/api/admin/auth/email-otp/verify',
    '/api/admin/auth/google',
    '/api/admin/check-session',
    '/api/admin/delhivery/sync-statuses',
    '/api/admin/mfa/enroll-start',
    '/api/admin/mfa/enroll-confirm',
    '/api/admin/mfa/verify',
    '/api/admin/mfa/challenge',
    '/api/admin/mfa/passkey',
    '/api/admin/mfa/enroll-passkey',
    // CLI device login (RFC 8628); the protected half lives under /api/admin/cli/, which this prefix doesn't match.
    '/api/admin/cli-auth/start',
    '/api/admin/cli-auth/poll',
  ]
  if (isAdminApiPath && publicApiPaths.some(path => pathname.startsWith(path))) {
    const limited = await applyRateLimit(request)
    if (limited) return limited
    return addSecurityHeaders(passThrough())
  }

  // Store jobs that are admin routes (feed syncs) run from the cron fan-out with CRON_SECRET, which no admin
  // principal resolves; the route checks it again. Only GET, only those paths.
  if (isAdminApiPath && request.method === 'GET' && hasBearer) {
    const { CRON_ADMIN_PATHS } = await import('./lib/shared/cron-jobs')
    const { verifyCronRequest } = await import('./lib/shared/cron-auth')
    if (CRON_ADMIN_PATHS.includes(pathname) && verifyCronRequest(request)) return addSecurityHeaders(passThrough())
  }

  if (isAdminSubdomain && (request.method === 'GET' || request.method === 'HEAD') && ADMIN_PWA_PATH_RE.test(pathname)) {
    return addSecurityHeaders(NextResponse.rewrite(new URL(`/admin${pathname}`, request.url), { request: { headers: stripped } }))
  }

  if (isAdminSubdomain) {
    // Ecom control-plane pages are ONLY available on admin.jeffistores.in (platform admin).
    // Tenant admin subdomains (admin-{slug}.jeffistores.in) must never expose these routes.
    if (isTenantAdminSubdomain && (pathname.startsWith('/ecom') || pathname.startsWith('/api/admin/ecom'))) {
      return new NextResponse('Not found', { status: 404 })
    }

    // On an admin host the panel is served at the root, so /admin/x is a duplicate of /x.
    if (isAdminPath) {
      const target = (pathname.replace(/^\/admin/, '') || '/') + request.nextUrl.search
      return NextResponse.redirect(buildRedirectUrl(request, target), 308)
    }

    if (isAdminApiPath) {
      // Admin API auth is handled below — fall through
    } else if (pathname.startsWith('/api/')) {
      // Store routes the admin UI calls on its own host. Bearer and service-account callers are held to
      // their deny list and the path's scope; cookie sessions are left to the routes, as before.
      if ((hasBearer || (!request.cookies.get(adminCookie)?.value && stripped.get('x-client-cert-serial'))) && (gateEnforced || logSampled())) {
        const p = await resolvePrincipal()
        if (p && (p.credential === 'bearer' || p.kind === 'service_account')) {
          const { principalGate } = await import('./lib/auth/admin-principal')
          const v = principalGate(p, pathname, request.method, { platform: false })
          if (v && gateEnforced) return addSecurityHeaders(NextResponse.json({ error: v.error }, { status: v.status }))
          if (v) logGate(v, p.kind)
        }
      }
      return addSecurityHeaders(passThrough())
    } else if (!isAdminPath) {
      // B2B portal pages have no admin equivalent — redirect to the business subdomain
      const BUSINESS_ONLY = ['/business/signin', '/business/signup', '/business/pending']
      if (BUSINESS_ONLY.some(p => pathname.startsWith(p))) {
        const prod = process.env.NODE_ENV === 'production'
        const businessOrigin = hostname.replace(/^admin\./, 'business.').replace(/:\d+$/, m => (prod ? '' : m))
        const proto = prod ? 'https' : 'http'
        return NextResponse.redirect(new URL(pathname, `${proto}://${businessOrigin}`))
      }
      // Rewrite subdomain root paths to /admin/* (same pattern as business subdomain)
      // e.g. admin.jeffistores.in/dashboard → served from /admin/dashboard
      const slug = pathname === '/' ? '' : pathname
      const search = request.nextUrl.search

      // Server actions answer on any page URL, the sign-in page included: none for a review session.
      if (request.method !== 'GET' && request.method !== 'HEAD' && (await isReviewToken(request.cookies.get(adminCookie)?.value))) {
        return reviewRefusal()
      }

      // Auth check before rewrite so server components receive x-user-id etc.
      const isAdminLogin = pathname === '/login'
      if (!isAdminLogin) {
        const token = request.cookies.get(adminCookie)?.value
        // Back to the same page and tab (e.g. an OAuth return's ?connected=…&tab=…) after signing in.
        const toLogin = () => {
          const u = buildRedirectUrl(request, '/login')
          if (pathname !== '/') u.searchParams.set('callbackUrl', `${pathname}${search}`)
          return u
        }
        if (!token) {
          return NextResponse.redirect(toLogin())
        }
        const payload = await inTenant(() => verifyToken(token, reqSignals))
        if (!payload) {
          const res = NextResponse.redirect(toLogin())
          res.cookies.delete(adminCookie)
          return res
        }
        // Also the landing after sign-in: a review account has no dashboard.
        if (payload.review && !reviewPageAllowed(`/admin${slug}`)) {
          return NextResponse.redirect(buildRedirectUrl(request, REVIEW_HOME))
        }
        const rewriteUrl = new URL(`/admin${slug}${search}`, request.url)
        if (`/admin${slug}`.startsWith('/admin/ecom') && !isPlatformAdmin(payload.role)) {
          return new NextResponse('Insufficient permissions', {
            status: 403,
            headers: { 'Content-Type': 'text/plain' },
          })
        }
        // Page-level scope gate. Only the /admin/* branch below used to run this, and on an
        // admin host every page arrives here instead — so pages were reachable without the
        // scope they declare. Most admin pages are server components that query directly
        // rather than through /api/admin, whose own gate would not have covered them.
        const pageScope = getScopeForPath(`/admin${slug}`)
        const locked = !!pageScope && !hasScope(payload.role, payload.scopes || [], pageScope) && isPlanLocked(payload.lockedScopes, pageScope)
        if (pageScope && !locked && !hasScope(payload.role, payload.scopes || [], pageScope)) {
          return new NextResponse('Insufficient permissions', {
            status: 403,
            headers: { 'Content-Type': 'text/plain' },
          })
        }
        const formWrite = locked ? null : formPageNeedsWrite(`/admin${slug}`, pageScope)
        if (formWrite && !hasScope(payload.role, payload.scopes || [], formWrite)) {
          return NextResponse.redirect(buildRedirectUrl(request, adminWritePathParent(slug || '/')))
        }
        // Block mobile users from write-action pages (orders exempt)
        if (isMobileUA(request.headers.get('user-agent')) && isAdminWritePath(`/admin${slug}`)) {
          const parentPath = adminWritePathParent(`/admin${slug}`)
          return NextResponse.redirect(buildRedirectUrl(request, `${parentPath}?desktop_required=1`))
        }
        // Set forwarded identity on the REQUEST headers (stripped) so both server
        // components AND getPool()'s x-tenant-slug bridge see them. stripped already
        // carries x-tenant-slug/x-tenant-id from above; forwarding it here is what
        // routes a tenant admin's queries to the tenant's own RDS.
        stripped.set('x-pathname', `/admin${slug}`)
        stripped.set('x-user-id', payload.adminId)
        stripped.set('x-username', payload.displayName || payload.email || 'Admin')
        stripped.set('x-user-role', payload.role)
        stripped.set('x-user-scopes', JSON.stringify(payload.scopes || []))
        // Not in the store's plan (the role would allow it): the page shows the plan-locked screen at its own URL.
        if (locked) stripped.set('x-plan-locked-scope', pageScope!)
        const response = NextResponse.rewrite(locked ? new URL('/admin/plan-locked', request.url) : rewriteUrl, { request: { headers: stripped } })
        return addSecurityHeaders(response)
      }
      return addSecurityHeaders(
        NextResponse.rewrite(new URL(`/admin${slug}${search}`, request.url), { request: { headers: stripped } })
      )
    }
  }

  const moved = isAdminSubdomain ? null : movedPage(pathname, request.nextUrl.search)
  if (moved && (request.method === 'GET' || request.method === 'HEAD')) {
    return addSecurityHeaders(NextResponse.redirect(buildRedirectUrl(request, moved), 308))
  }

  const sitePageRedirect = SITE_PAGE_REDIRECTS[pathname]
  if (sitePageRedirect && !isAdminSubdomain && request.method === 'GET' && !previewToken) {
    // On a lookup failure the page decides, as before.
    const has = await inTenant(() => hasPublishedSitePage(sitePageRedirect.page, request.headers.get('user-agent'))).catch(() => true)
    if (!has) return addSecurityHeaders(NextResponse.redirect(buildRedirectUrl(request, sitePageRedirect.to + request.nextUrl.search), 307))
  }

  if (isAdminApiPath) {
    // OAuth callbacks return cross-site from the provider; the SameSite=Strict admin cookie is not
    // sent. These authenticate via the HMAC-signed `state` in the route handler, not the session cookie.
    const oauthCallbackPaths = [
      '/api/admin/data-source/google/callback',
      '/api/admin/team-hub/google/callback',
      '/api/admin/integrations/google/callback',
      '/api/admin/integrations/amazon/callback',
      '/api/admin/integrations/amazon/login',
      '/api/admin/integrations/amazon-ads/callback',
      '/api/admin/integrations/meta-ads/callback',
      '/api/admin/flipkart/oauth/callback',
      '/api/admin/social/callback',
      '/api/admin/social/network/callback',
    ]
    if (oauthCallbackPaths.some(p => pathname.startsWith(p)) && request.method === 'GET') {
      const res = addSecurityHeaders(passThrough())
      // SP-API requires no-referrer on its Log-in and redirect URIs.
      if (pathname.startsWith('/api/admin/integrations/amazon/')) res.headers.set('Referrer-Policy', 'no-referrer')
      return res
    }

    // Log mode: a cert-carrying call goes straight through, as it always has; a sample is checked and logged.
    if (!gateEnforced && proxyCert.serial && !onController && !logSampled()) return addSecurityHeaders(passThrough())

    // One principal for every caller: bearer (session or extension token), cookie session, or a
    // service account's client cert. Session CN check, deny list, path scope, platform-only ecom.
    const { principalGate } = await import('./lib/auth/admin-principal')
    const principal = await resolvePrincipal()
    let verdict: { status: 401 | 403; error: string; reason: string } | null = null
    if (!principal) {
      const presented = hasBearer || !!request.cookies.get(adminCookie)?.value
      verdict = presented
        ? { status: 401, error: 'Invalid token', reason: 'invalid_credential' }
        : { status: 401, error: 'Unauthorized', reason: 'no_credential' }
    } else {
      const certCN = proxyCert.commonName || ''
      const presentedSerial = normaliseCertSerial(proxyCert.serial)
      const serialMismatch = onController && principal.kind === 'session' && !!presentedSerial && !!principal.authCertSerial && principal.authCertSerial !== presentedSerial
      verdict =
        (principal.kind === 'session' && certCN && !certCN.includes(' ') && principal.authCertCN !== certCN) || serialMismatch
          ? { status: 403, error: 'Certificate does not match authenticated user', reason: 'cert_cn' }
          : principalGate(principal, pathname, request.method, { controller: onController })
      // The controller's API takes only controller sessions (principalGate), and any change needs a fresh step-up.
      if (!verdict && onController && principal.controller) {
        const { controllerStepUpVerdict } = await import('./lib/controller-auth/gate')
        const c = await controllerStepUpVerdict(principal.controller, request.method, request.headers.get('x-forwarded-host') || request.headers.get('host') || hostname)
        if (c) return addSecurityHeaders(NextResponse.json(c.body, { status: c.status }))
      }
    }

    // The controller host never runs in log mode: controller members only, whatever ADMIN_PRINCIPAL_GATE says.
    if (!gateEnforced && proxyCert.serial && !onController) {
      if (verdict) logGate(verdict, principal?.kind ?? null)
      return addSecurityHeaders(passThrough())
    }
    if (verdict) return NextResponse.json({ error: verdict.error }, { status: verdict.status })
    stripped.set('x-admin-principal', principal!.kind)
    return addSecurityHeaders(passThrough())
  }

  // The admin panel lives only on admin hosts, in development as in production: admin.<root> (admin.localhost
  // locally) and admin-{slug}.<root>, served at the root. /admin on any other host is refused.
  if (isAdminPath) {
    return new NextResponse('Admin access requires the admin subdomain', {
      status: 403,
      headers: { 'Content-Type': 'text/plain' },
    })
  }

  return addSecurityHeaders(passThrough())
}
