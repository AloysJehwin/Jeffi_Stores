import { isPlatformAdmin } from '@/lib/auth/scopes'

// Who may use controller.<root>: a platform-scoped administrator session whose email is in
// CONTROLLER_OWNER_EMAILS. One check for middleware, the principal gate and the layout.

const NIL = '00000000-0000-0000-0000-000000000000'

export const controllerOwnerEmails = (): string[] =>
  (process.env.CONTROLLER_OWNER_EMAILS || 'admin@jeffistores.in')
    .split(',')
    .map(e => e.trim().toLowerCase())
    .filter(Boolean)

export interface ControllerCaller {
  email?: string | null
  role: string
  tenantId?: string | null
  kind?: string
}

export type ControllerRefusal = 'tenant_scoped' | 'not_administrator' | 'not_owner' | 'credential'

/** null = allowed. Only cookie/bearer sessions count; tokens and service accounts never reach the controller host. */
export function controllerRefusal(c: ControllerCaller | null | undefined): ControllerRefusal | null {
  if (!c) return 'credential'
  if (c.kind && c.kind !== 'session') return 'credential'
  if (c.tenantId && c.tenantId !== NIL) return 'tenant_scoped'
  if (!isPlatformAdmin(c.role)) return 'not_administrator'
  if (!c.email || !controllerOwnerEmails().includes(c.email.toLowerCase())) return 'not_owner'
  return null
}

export const controllerApiVerdict = (c: ControllerCaller | null | undefined) => {
  const reason = controllerRefusal(c)
  return reason ? { status: (reason === 'credential' ? 401 : 403) as 401 | 403, error: 'Not available on the controller', reason: `controller:${reason}` } : null
}

/** The controller's own sign-in page (same host), with a way back to the page asked for. */
export function controllerLoginUrl(next: string): string {
  const safe = /^\/(?![/\\])/.test(next) && !next.startsWith('/login') ? next : '/'
  return safe === '/' ? '/login' : `/login?next=${encodeURIComponent(safe)}`
}
