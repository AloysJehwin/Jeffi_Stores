import { NextRequest, NextResponse } from 'next/server'
import { notFound } from 'next/navigation'
import { requireController } from '@/lib/controller-auth/gate'
import { controllerPageScope } from '@/lib/controller-auth/page'
import type { ControllerScope } from '@/lib/controller-auth/roles'
import type { ControllerSession } from '@/lib/controller-auth/sessions'

// The one place that decides who may use Support (the owner inbox, canned replies, Tenant 360), for pages and APIs.
// The controller member's session (controller_sid) with the support scope each action needs; any write also needs a
// fresh step-up (requireController).

export type SupportAction = 'read' | 'reply' | 'manage' | 'tenant_write'

/** The controller scope each action needs. */
export const SUPPORT_SCOPES: Record<SupportAction, ControllerScope> = {
  read: 'support:read',
  reply: 'support:write',
  manage: 'support:write',
  tenant_write: 'support:write',
}

/** Who is acting in Support: a controller member. */
export interface SupportPrincipal {
  /** controller_users.id: assignee and author ids and the audit actor. */
  controllerUserId: string
  name: string
  email: string | null
  role: string
}

const toPrincipal = (s: ControllerSession): SupportPrincipal => ({ controllerUserId: s.userId, name: s.name || s.email || 'Jeffi team', email: s.email ?? null, role: s.role })

/** API routes: the principal, or the response to return (401, 403, or 403 step_up_required for a stale write). */
export async function supportGate(request: NextRequest, action: SupportAction): Promise<SupportPrincipal | NextResponse> {
  const s = await requireController(request, SUPPORT_SCOPES[action])
  return s instanceof NextResponse ? s : toPrincipal(s)
}

/** Server pages: the principal, or a 404 for anyone else (middleware and ControllerLayout refuse them first). */
export async function supportPageGate(action: SupportAction = 'read'): Promise<SupportPrincipal> {
  const s = await controllerPageScope(SUPPORT_SCOPES[action])
  if (!s) notFound()
  return toPrincipal(s)
}
