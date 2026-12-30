import { apiRefusal, pageRefusal, type ControllerRole, type ControllerScope, type ScopeHolder } from '@/lib/controller-auth/roles'

// Who may use controller.<root>: an active controller member (controller_users) signed in through the controller's own
// sign-in, limited to their effective scopes (custom, else their role's). Nothing here reads store admins. CONTROLLER_OWNER_EMAILS is the bootstrap
// list: those addresses onboard as administrators and can't be removed or demoted from the panel.

export const controllerOwnerEmails = (): string[] =>
  (process.env.CONTROLLER_OWNER_EMAILS || 'admin@jeffistores.in')
    .split(',')
    .map(e => e.trim().toLowerCase())
    .filter(Boolean)

/** The controller member behind a request on the controller host. */
export interface ControllerActor {
  userId: string
  email: string
  name: string | null
  role: ControllerRole
  /** Custom scopes; null/absent = the role's preset. */
  scopes?: ControllerScope[] | null
  /** The role's edited preset; null/absent = the built-in one. */
  preset?: ControllerScope[] | null
  sessionId: string
  stepUpAt: string | null
  methods: string[]
}

export interface ControllerCaller {
  kind?: string
  controller?: ControllerActor | null
}

export interface ControllerVerdict {
  status: 401 | 403
  error: string
  reason: string
}

/** null = allowed. Only a controller session counts; admin sessions, tokens and service accounts never do. */
export function controllerApiVerdict(c: ControllerCaller | null | undefined, path: string, method: string): ControllerVerdict | null {
  if (!c || (c.kind && c.kind !== 'session') || !c.controller) return { status: 401, error: 'Sign in to the controller.', reason: 'controller:credential' }
  const need = apiRefusal(c.controller, path, method)
  return need ? { status: 403, error: 'Your controller role does not include this.', reason: `controller:scope:${need}` } : null
}

/** null = the member's scopes open this page. */
export function controllerPageRefusal(who: ScopeHolder, path: string): string | null {
  return pageRefusal(who, path)
}

/** The controller's own sign-in page (same host), with a way back to the page asked for. */
export function controllerLoginUrl(next: string): string {
  const safe = /^\/(?![/\\])/.test(next) && !next.startsWith('/login') ? next : '/'
  return safe === '/' ? '/login' : `/login?next=${encodeURIComponent(safe)}`
}
