import 'server-only'
import { NextRequest, NextResponse } from 'next/server'
import { requireController } from '@/lib/controller-auth/gate'
import { controllerPageScope } from '@/lib/controller-auth/page'
import { scopeFor } from '@/lib/controller-auth/roles'

// Who may use Clouds & nodes: the one place the page and its API decide. The controller member's session
// (controller_sid) with infrastructure:read to view and infrastructure:write to act; any action needs a fresh step-up.

export type InfrastructureNeed = 'read' | 'write'

/** The controller member acting, as this page's code sees them. */
export interface InfraActor {
  id: string
  email: string | null
}

/** The page's gate: the signed-in member, or null (the page sends them away). */
export async function infrastructurePageActor(): Promise<InfraActor | null> {
  const s = await controllerPageScope('infrastructure:read')
  return s ? { id: s.userId, email: s.email } : null
}

/** The API gate for this page's actions: the member's scope and, for a change, a step-up within the controller's window. */
export async function requireInfrastructure(request: NextRequest, need: InfrastructureNeed): Promise<InfraActor | NextResponse> {
  const s = await requireController(request, scopeFor('infrastructure', need === 'write' ? 'POST' : 'GET'))
  if (s instanceof NextResponse) return s
  return { id: s.userId, email: s.email }
}
