import 'server-only'
import { getAdminSession } from '@/lib/auth/admin-auth'
import { hasScope } from '@/lib/auth/scopes'
import type { JWTPayload } from '@/lib/auth/jwt'

export class ActionScopeError extends Error {
  constructor() {
    super('Insufficient permissions')
  }
}

/**
 * The gate every mutating admin server action starts with. A server action can be called from any admin page
 * (its id is global to the app), so the page's own scope gate in middleware never covers it.
 */
export async function requireActionScope(scope: string): Promise<JWTPayload> {
  const session = await getAdminSession()
  if (!session || !hasScope(session.role, session.scopes || [], scope)) throw new ActionScopeError()
  return session
}
