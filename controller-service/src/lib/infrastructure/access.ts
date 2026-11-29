import 'server-only'
import { NextRequest, NextResponse } from 'next/server'
import { controllerApiVerdict, controllerRefusal, type ControllerCaller } from '@/lib/auth/controller-access'

// Who may use Clouds & nodes: the one place the page and its API decide. Today: the controller owners
// (controllerRefusal) on the admin session, with a fresh step-up for any action. When the controller gets its own
// principal (controller_users) and roles, only this file changes; callers see an InfraActor, never an admins id.

export type InfrastructureNeed = 'read' | 'write'

/** The person acting, as this page's code sees them. `id` is opaque: never join it to admins. */
export interface InfraActor {
  id: string
  email: string | null
}

/**
 * Future `infrastructure:read` / `infrastructure:write` controller scopes (the controller's own roles). Returns why
 * the caller may not, or null. Until those roles exist every controller owner may read and act, so this allows all.
 */
export function infrastructureScopeRefusal(_caller: ControllerCaller & { scopes?: string[] }, _need: InfrastructureNeed): string | null {
  return null
}

/** null = allowed. */
export function infrastructurePageRefusal(caller: (ControllerCaller & { scopes?: string[] }) | null | undefined): string | null {
  const c = controllerRefusal(caller)
  if (c) return `controller:${c}`
  return infrastructureScopeRefusal(caller!, 'read')
}

/** The page's gate: the signed-in actor, or null (the page sends them away). */
export async function infrastructurePageActor(): Promise<InfraActor | null> {
  const { getAdminSession } = await import('@/lib/auth/admin-auth')
  const s = await getAdminSession()
  if (!s) return null
  if (infrastructurePageRefusal({ email: s.email, role: s.role ?? '', tenantId: s.tenantId, scopes: s.scopes })) return null
  return { id: s.adminId, email: s.email ?? null }
}

/**
 * The API gate for this page's actions: a controller owner's own controller session, the scope hook, and for a
 * change a passkey or authenticator step-up within the controller's window. The middleware asks the same on the
 * controller host; this repeats it so the action never runs on an older admin-panel session or another host.
 */
export async function requireInfrastructure(request: NextRequest, need: InfrastructureNeed): Promise<InfraActor | NextResponse> {
  const { resolveAdminPrincipal } = await import('@/lib/auth/admin-principal')
  const p = await resolveAdminPrincipal(request)
  if (!p) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const v = controllerApiVerdict(p)
  if (v) return NextResponse.json({ error: v.error }, { status: v.status })
  const scope = infrastructureScopeRefusal(p, need)
  if (scope) return NextResponse.json({ error: 'Insufficient permissions', reason: scope }, { status: 403 })
  const { controllerSessionVerdict } = await import('@/lib/auth/controller-session')
  const s = await controllerSessionVerdict(p, need === 'write' ? request.method : 'GET')
  if (s) return NextResponse.json(s.body, { status: s.status })
  return { id: p.adminId, email: p.email ?? null }
}
