import { NextRequest, NextResponse } from 'next/server'
import { notFound } from 'next/navigation'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { getAdminSession } from '@/lib/auth/admin-auth'
import { controllerApiVerdict, controllerRefusal } from '@/lib/auth/controller-access'
import { controllerSessionVerdict } from '@/lib/auth/controller-session'

// The one place that decides who may use Support (the owner inbox, canned replies, Tenant 360), for pages and APIs.
// Today: the controller gate (a platform administrator in CONTROLLER_OWNER_EMAILS with a controller session; any write
// needs a fresh step-up). TODO(controller_users): when the controller identity branch merges, resolve the controller
// principal here instead of the admin session, fill controllerUserId, and check SUPPORT_SCOPES in supportScopeRefusal.

export type SupportAction = 'read' | 'reply' | 'manage' | 'tenant_write'

/** The scope each action needs once controller roles exist (administrator, admin/manager, support, viewer...). */
export const SUPPORT_SCOPES: Record<SupportAction, string> = {
  read: 'support:read',
  reply: 'support:write',
  manage: 'support:write',
  tenant_write: 'support:tenants',
}

/** Who is acting in Support. */
export interface SupportPrincipal {
  /** The admin session's id: the step-up and today's audit trail key on it. */
  adminId: string
  /** controller_users.id: assignee and author ids. Null until controller users exist, so nothing is assigned. */
  controllerUserId: string | null
  name: string
  email: string | null
  scopes: string[]
}

interface Caller {
  adminId: string
  email?: string | null
  role: string
  scopes?: string[] | null
  first_name?: string | null
  last_name?: string | null
  displayName?: string | null
}

const toPrincipal = (a: Caller): SupportPrincipal => ({
  adminId: a.adminId,
  controllerUserId: null,
  name: a.displayName || [a.first_name, a.last_name].filter(Boolean).join(' ').trim() || a.email || 'Jeffi team',
  email: a.email ?? null,
  scopes: a.scopes ?? [],
})

/** The future `support:*` check; null = allowed. Every caller the controller gate admits passes today. */
export function supportScopeRefusal(_p: SupportPrincipal, _action: SupportAction): string | null {
  return null
}

/** API routes: the principal, or the response to return (401, 403, or 403 step_up_required for a stale write). */
export async function supportGate(request: NextRequest, action: SupportAction): Promise<SupportPrincipal | NextResponse> {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const v = controllerApiVerdict({ email: admin.email, role: admin.role })
  if (v) return NextResponse.json({ error: v.error }, { status: v.status })
  // Middleware does this on the controller host; the routes also answer under /api/admin/ecom on the admin host.
  const s = await controllerSessionVerdict({ adminId: admin.adminId, sessionId: admin.sessionId }, request.method)
  if (s) return NextResponse.json(s.body, { status: s.status })
  const p = toPrincipal(admin)
  if (supportScopeRefusal(p, action)) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  return p
}

/** Server pages: the principal, or a 404 for anyone else (middleware and ControllerLayout refuse them first). */
export async function supportPageGate(action: SupportAction = 'read'): Promise<SupportPrincipal> {
  const s = await getAdminSession()
  if (!s || controllerRefusal({ email: s.email, role: s.role, tenantId: s.tenantId })) notFound()
  const p = toPrincipal(s as Caller)
  if (supportScopeRefusal(p, action)) notFound()
  return p
}
