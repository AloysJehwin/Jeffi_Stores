import 'server-only'
import { NextResponse, type NextRequest } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope, isPlatformAdmin } from '@/lib/auth/scopes'
import { controllerHostRefusal, controllerSessionOf, onControllerHost } from '@/lib/controller-auth/gate'
import { apiRefusal } from '@/lib/controller-auth/roles'
import type { MergeActor } from './merge'

// Merging customers and undoing a merge: platform staff only, the same check as the country prices
// (lib/region/country-prices-access), with ecom_customers:write. On the controller host the member's own role scopes
// apply on top (middleware) and a fresh step-up comes first.

export const mayMerge = (admin: { role: string; scopes?: string[] }) => isPlatformAdmin(admin.role) && hasScope(admin.role, admin.scopes ?? [], 'ecom_customers:write')

/** The acting admin, or the refusal. */
export async function mergeGate(request: NextRequest): Promise<Response | MergeActor> {
  const refused = await controllerHostRefusal(request)
  if (refused) return refused
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!mayMerge(admin)) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  const session = await controllerSessionOf(request).catch(() => null)
  return { id: session?.userId ?? null, email: session?.email ?? admin.email ?? null }
}

/** Whether Merge and Undo would be let through for this admin, so the page can grey them out with the reason. */
export async function mayMergeFor(request: NextRequest, admin: { role: string; scopes?: string[] }): Promise<boolean> {
  if (!mayMerge(admin)) return false
  if (!onControllerHost(request)) return true
  const member = await controllerSessionOf(request).catch(() => null)
  return !!member && !apiRefusal(member, '/api/admin/ecom/customers/merge', 'POST')
}
