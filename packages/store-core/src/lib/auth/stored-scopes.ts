import { effectiveScopes } from '@/lib/auth/auth-sessions'
import { storeAdminRole } from '@/lib/auth/scopes'

/**
 * An admins row's scopes as a session would hold them (effectiveScopes): the store owner follows the plan (Jeffi
 * Stores' own, Enterprise, when no tenant is in context). Use it wherever a role and scopes are read straight from `admins`. If the
 * store can't be resolved, the stored scopes stand (never widened).
 */
export async function storedAdminScopes(role: string | null | undefined, scopes: unknown): Promise<string[]> {
  const raw = Array.isArray(scopes) ? (scopes as string[]) : []
  let tenantId: string | null
  try {
    const { resolveTenantId } = await import('@/lib/tenancy/tenant-context')
    tenantId = await resolveTenantId()
  } catch {
    return raw
  }
  return effectiveScopes(tenantId, raw, storeAdminRole(String(role ?? '')))
}
