import 'server-only'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { ambientSessionSignals } from '@/lib/auth/session-signals-request'
import { CONTROLLER_SID } from '@/lib/controller-auth/gate'
import { hasControllerScope, scopeFor, type ControllerArea, type ControllerScope } from '@/lib/controller-auth/roles'
import { resolveControllerSession, type ControllerSession } from '@/lib/controller-auth/sessions'

/** Server pages and actions: the controller member behind controller_sid, or null. Never the admin cookie. */
export async function controllerPageSession(): Promise<ControllerSession | null> {
  return resolveControllerSession((await cookies()).get(CONTROLLER_SID)?.value, await ambientSessionSignals()).catch(() => null)
}

/** The member when their effective scopes hold this scope, else null. */
export async function controllerPageScope(scope: ControllerScope): Promise<ControllerSession | null> {
  const s = await controllerPageSession()
  return s && hasControllerScope(s, scope) ? s : null
}

/** A page's own gate: the member when their scopes hold `<area>:read`, else the no-access page (middleware refuses first). */
export async function controllerPageArea(area: ControllerArea): Promise<ControllerSession> {
  const s = await controllerPageScope(scopeFor(area, 'GET'))
  if (!s) redirect('/no-access')
  return s
}
