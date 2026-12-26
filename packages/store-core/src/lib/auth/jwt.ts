import { SignJWT, jwtVerify } from 'jose'
import { NextRequest, NextResponse } from 'next/server'
import { hasScope, getScopeForPath } from '@/lib/auth/scopes'
import { resolveSession, type SessionSignals } from '@/lib/auth/auth-sessions'
import { extractSessionSignals, ambientSessionSignals } from '@/lib/auth/session-signals-request'
import type { ControllerActor } from '@/lib/auth/controller-access'

// OPAQUE SESSIONS: the auth cookie value is the session id (a uuid), NOT a JWT.
// authenticate*/verify* read the cookie and resolveSession() it (Postgres) — the single
// source of truth shared with the Node-runtime middleware. Legacy signed-JWT cookies
// (eyJ...) fail resolveSession's uuid guard → null → forced re-login. jose/JWT_SECRET
// remain only for the still-stateless review tokens.

if (!process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET environment variable is not set')
}

const JWT_SECRET = new TextEncoder().encode(process.env.JWT_SECRET)

// Single source of truth for admin session lifetime (cookie maxAge + session TTL).
export const JWT_EXPIRES_IN = '8h'
export const JWT_MAX_AGE_S = 8 * 60 * 60

export interface JWTPayload {
  sessionId?: string
  deadlineAt?: string
  expiresAt?: string
  adminId: string
  first_name?: string
  last_name?: string
  email?: string
  displayName?: string
  role: string
  scopes: string[]
  /** Store admin sessions: scopes the role grants but the store's plan doesn't sell (scopeGrant). */
  lockedScopes?: string[]
  authCertCN?: string
  tenantId?: string | null
  /** controller.<root> only: the controller member (getAdminSession there never returns a store admin). */
  controller?: ControllerActor
  [key: string]: any
}

export interface UserJWTPayload {
  userId: string
  email: string
  isBusiness?: boolean
  approvalStatus?: string
  scopes?: string[]
  sid?: string
  [key: string]: any
}

export async function authenticateBusiness(request: NextRequest): Promise<UserJWTPayload | null> {
  const sid = getTokenFromRequest(request, 'business_sid')
  if (!sid) return null
  const s = await resolveSession(sid, extractSessionSignals(request))
  if (!s || s.principalType !== 'business') return null
  return {
    userId: s.principalId,
    email: s.email || '',
    isBusiness: true,
    approvalStatus: s.approvalStatus || undefined,
    scopes: s.scopes,
    sid,
    sessionId: s.sessionId,
  }
}

export interface AdminJWTPayload {
  adminId: string
  first_name?: string
  last_name?: string
  email?: string
  role: string
  scopes: string[]
  /** Store admin sessions: scopes the role grants but the plan doesn't sell. */
  lockedScopes?: string[]
  /** A review sign-in (admin-review.ts). */
  review?: boolean
  sid?: string
  sessionId?: string
  deadlineAt?: string
  expiresAt?: string
  /** controller.<root> only: the controller member (role 'administrator' above is the legacy-handler view). */
  controller?: ControllerActor
}

export async function verifyToken(
  token: string,
  current?: string | null | SessionSignals,
  opts?: { touch?: boolean }
): Promise<JWTPayload | null> {
  // Opaque admin-session resolve (token = the sid). Used by middleware + admin server
  // components. authCertCN comes from the snapshot on the session row. `current` carries the
  // request's device-binding signals (UA family, accept-language, sec-ch-ua-platform, ip, fp);
  // a bare string is accepted for back-compat and treated as the UA. On a clear multi-signal
  // mismatch resolveSession revokes the session (device binding).
  const s = await resolveSession(token, current === undefined ? await ambientSessionSignals() : current, opts)
  if (!s || s.principalType !== 'admin') return null
  return {
    adminId: s.principalId,
    email: s.email || undefined,
    role: s.role || '',
    scopes: s.scopes,
    lockedScopes: s.lockedScopes,
    ...(s.review ? { review: true } : {}),
    authCertCN: s.certCN || undefined,
    sid: s.sid,
    sessionId: s.sessionId,
    deadlineAt: s.deadlineAt,
    expiresAt: s.expiresAt,
    displayName: s.displayName || undefined,
    tenantId: s.tenantId,
  }
}

function getTokenFromRequest(request: NextRequest, cookieName: string): string | null {
  const authHeader = request.headers.get('authorization')
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7)
  }
  return request.cookies.get(cookieName)?.value || null
}

// Verify a scoped extension token (minted by POST /api/admin/token/generate). This is a
// STANDALONE signed JWT (not a session), so we jwtVerify it against JWT_SECRET and accept
// ONLY tokens tagged type='extension_token' — rejecting review/other JWTs from being
// replayed as admin. Returns an AdminJWTPayload (no sid) or null.
export async function verifyExtensionToken(token: string): Promise<AdminJWTPayload | null> {
  try {
    const { payload } = await jwtVerify(token, JWT_SECRET)
    if (payload.type !== 'extension_token') return null
    if (!payload.adminId) return null
    return {
      adminId: payload.adminId as string,
      email: (payload.email as string) || undefined,
      first_name: (payload.first_name as string) || undefined,
      last_name: (payload.last_name as string) || undefined,
      role: (payload.role as string) || '',
      scopes: Array.isArray(payload.scopes) ? (payload.scopes as string[]) : [],
    }
  } catch {
    return null
  }
}

export async function authenticateUser(request: NextRequest): Promise<UserJWTPayload | null> {
  const sid = getTokenFromRequest(request, 'user_sid')
  if (!sid) return null
  const s = await resolveSession(sid, extractSessionSignals(request))
  if (!s || s.principalType !== 'customer') return null
  return { userId: s.principalId, email: s.email || '', scopes: s.scopes, sid }
}

// Authenticates regular users OR business users.
// Checks X-Auth-Portal header to determine which cookie to use:
//   X-Auth-Portal: business → ONLY tries business_sid (no customer fallback)
//   (default)               → tries user_sid first, then business_sid
// No cross-portal fallback when portal is explicit — prevents a user logged into both
// portals from having writes land on the wrong account if one token expires.
export async function authenticateAnyUser(request: NextRequest): Promise<UserJWTPayload | null> {
  const portal = request.headers.get('x-auth-portal')
  if (portal === 'business') {
    return await authenticateBusiness(request)
  }
  return (await authenticateUser(request)) ?? (await authenticateBusiness(request))
}

/** The admin who holds the scope (or every one of several); null for any admin. */
export async function requireAdminScope(
  request: NextRequest,
  scope: string | string[] | null
): Promise<AdminJWTPayload | NextResponse> {
  const refused = await (await import('@/lib/controller-auth/gate')).controllerHostRefusal(request)
  if (refused) return refused
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (scope && ![scope].flat().every(s => hasScope(admin.role, admin.scopes, s))) {
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  }
  return admin
}

/**
 * Any admin principal (admin-principal.ts): cookie or bearer session, gateway header, jfc_/jsa_ token,
 * extension token, or a service account's client certificate. Every non-session principal is held to its
 * deny list here, and all but the legacy extension JWT to the path's scope and the platform gate too,
 * whatever the middleware gate mode.
 * `passive`: a tab checking in on its own (session check, event stream, bell poll), not the admin acting.
 */
export async function authenticateAdmin(
  request: NextRequest,
  opts?: { passive?: boolean }
): Promise<AdminJWTPayload | null> {
  const { resolveAdminPrincipal, principalGate, toAdminPayload } = await import('@/lib/auth/admin-principal')
  const p = await resolveAdminPrincipal(request, { touch: !opts?.passive })
  if (!p) return null
  const path = request.nextUrl?.pathname
  if (p.kind !== 'session' && path) {
    const strict = p.kind !== 'extension' || !!p.tokenId
    if (principalGate(p, path, request.method || 'GET', { scope: strict, platform: strict })) return null
  }
  // A controller member: held to their role here too, and recorded as themselves, never as an admin.
  if (p.controller && path && principalGate(p, path, request.method || 'GET', { controller: true })) return null
  const result = toAdminPayload(p)
  if (result.adminId && typeof process !== 'undefined' && process.versions?.node) {
    try {
      const mod = await import('@/lib/auth/audit-context')
      if (p.controller) mod.setAuditController({ id: p.controller.userId, email: p.controller.email })
      else mod.setAuditAdminId(result.adminId)
    } catch {}
  }
  return result
}

export interface ServiceAccountPayload {
  id: string
  name: string
  allowed_scopes: string[]
}

export async function authenticateServiceAccount(request: NextRequest): Promise<ServiceAccountPayload | null> {
  const certSerial = (request.headers.get('x-client-cert-serial') || '').trim()
  // Cert serials are hex strings. Reject anything that isn't.
  if (!certSerial || !/^[0-9a-fA-F]+$/.test(certSerial)) return null

  const { queryOne } = await import('@/lib/shared/db')
  const sa = await queryOne<ServiceAccountPayload>(
    `SELECT id, name, allowed_scopes FROM service_accounts
     WHERE LTRIM(LOWER(serial_number), '0') = $1 AND is_revoked = false`,
    // Proxies print the minimal hex (no leading 00 bytes); stored serials keep the full 16 bytes.
    [certSerial.toLowerCase().replace(/^0+/, '')]
  )
  if (!sa) return null

  queryOne(`UPDATE service_accounts SET last_used_at = NOW() WHERE id = $1`, [sa.id]).catch(() => {})
  // Held to the store's plan, as the principal resolver does.
  const { getCurrentTenant } = await import('@/lib/tenancy/tenant-context')
  const tenantId = getCurrentTenant()?.tenantId ?? request.headers.get('x-tenant-id') ?? null
  if (!tenantId) return sa
  const { effectiveScopes } = await import('@/lib/auth/auth-sessions')
  return { ...sa, allowed_scopes: await effectiveScopes(tenantId, Array.isArray(sa.allowed_scopes) ? sa.allowed_scopes : [], 'service_account') }
}

export async function requireUserScope(request: NextRequest, scope: string): Promise<UserJWTPayload | NextResponse> {
  const user = await authenticateUser(request)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!(user.scopes ?? []).includes(scope)) {
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  }
  return user
}

export interface ReviewTokenPayload {
  orderId: string
  productId: string
  userId: string
}

export async function generateReviewToken(payload: ReviewTokenPayload): Promise<string> {
  return new SignJWT({ ...payload, type: 'review_token' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('48h')
    .sign(JWT_SECRET)
}

export async function verifyUserToken(
  token: string,
  current?: string | null | SessionSignals
): Promise<UserJWTPayload | null> {
  const s = await resolveSession(token, current === undefined ? await ambientSessionSignals() : current)
  if (!s || s.principalType !== 'customer') return null
  return { userId: s.principalId, email: s.email || '', scopes: s.scopes, sid: s.sid }
}

export async function verifyBusinessToken(
  token: string,
  current?: string | null | SessionSignals
): Promise<UserJWTPayload | null> {
  const s = await resolveSession(token, current === undefined ? await ambientSessionSignals() : current)
  if (!s || s.principalType !== 'business') return null
  // Default unknown → 'pending' (fail-closed): the middleware gates pending/rejected, so
  // a session without a snapshotted status must NOT be treated as approved.
  return {
    userId: s.principalId,
    email: s.email || '',
    isBusiness: true,
    approvalStatus: s.approvalStatus || 'pending',
    scopes: s.scopes,
    sid: s.sid,
  }
}

export async function verifyReviewToken(token: string): Promise<ReviewTokenPayload | null> {
  try {
    const { payload } = await jwtVerify(token, JWT_SECRET)
    if (payload.type !== 'review_token') return null
    if (!payload.orderId || !payload.productId || !payload.userId) return null
    return {
      orderId: payload.orderId as string,
      productId: payload.productId as string,
      userId: payload.userId as string,
    }
  } catch {
    return null
  }
}

// One job only: lets a customer set their own date of birth from an email link without
// signing in. Scoped by `type` so it can't be replayed as a session or review token.
export async function generateBirthdayToken(userId: string): Promise<string> {
  return new SignJWT({ userId, type: 'birthday_token' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('30d')
    .sign(JWT_SECRET)
}

export async function verifyBirthdayToken(token: string): Promise<{ userId: string } | null> {
  try {
    const { payload } = await jwtVerify(token, JWT_SECRET)
    if (payload.type !== 'birthday_token' || typeof payload.userId !== 'string') return null
    return { userId: payload.userId }
  } catch {
    return null
  }
}
