import 'server-only'
import { cookies } from 'next/headers'
import { ambientSessionSignals } from '@/lib/auth/session-signals-request'
import { CONTROLLER_SID } from '@/lib/controller-auth/gate'
import { hasControllerScope, type ControllerScope } from '@/lib/controller-auth/roles'
import { resolveControllerSession, type ControllerSession } from '@/lib/controller-auth/sessions'

/** Server pages and actions: the controller member behind controller_sid, or null. Never the admin cookie. */
export async function controllerPageSession(): Promise<ControllerSession | null> {
  return resolveControllerSession((await cookies()).get(CONTROLLER_SID)?.value, await ambientSessionSignals()).catch(() => null)
}

/** The member when their role holds this scope, else null. */
export async function controllerPageScope(scope: ControllerScope): Promise<ControllerSession | null> {
  const s = await controllerPageSession()
  return s && hasControllerScope(s.role, scope) ? s : null
}
