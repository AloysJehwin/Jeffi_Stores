import { verifyToken, type JWTPayload } from '@/lib/auth/jwt'
import { readAdminSid } from '@/lib/auth/admin-cookie'
import { isControllerHost } from '@/lib/tenancy/admin-host'

// Canonical admin-session resolver for admin server components (layout.tsx + the ~20
// page.tsx files that read admin_sid directly). The cookie value is the opaque session
// id; verifyToken now resolves it against the server-side session (revoked/idle/expiry),
// so no separate validateSession call is needed.
// On controller.<root> it resolves the controller member instead (controller_sid), in the same shape: role
// 'administrator' for pages written for the admin API, the member and their real role under `controller`.
export async function getAdminSession(): Promise<JWTPayload | null> {
  try {
    const { headers } = await import('next/headers')
    const h = await headers()
    if (isControllerHost(h.get('x-forwarded-host') ?? h.get('host') ?? '')) return await controllerSessionAsAdmin()
  } catch {
    /* outside a request */
  }
  const token = await readAdminSid()
  if (!token) return null
  try {
    return await verifyToken(token)
  } catch {
    return null
  }
}

async function controllerSessionAsAdmin(): Promise<JWTPayload | null> {
  const [{ cookies }, { resolveControllerSession }, { actorOf, CONTROLLER_SID }, { ambientSessionSignals }] = await Promise.all([
    import('next/headers'),
    import('@/lib/controller-auth/sessions'),
    import('@/lib/controller-auth/gate'),
    import('@/lib/auth/session-signals-request'),
  ])
  const s = await resolveControllerSession((await cookies()).get(CONTROLLER_SID)?.value, await ambientSessionSignals()).catch(() => null)
  if (!s) return null
  return {
    adminId: s.userId,
    email: s.email,
    role: 'administrator',
    scopes: [],
    displayName: s.name ?? undefined,
    sid: s.sid,
    sessionId: s.sessionId,
    deadlineAt: s.deadlineAt,
    expiresAt: s.expiresAt,
    authCertCN: s.certCN ?? undefined,
    tenantId: null,
    controller: actorOf(s),
  }
}
