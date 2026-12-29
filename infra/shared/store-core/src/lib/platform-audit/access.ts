import 'server-only'
import { headers } from 'next/headers'
import { controllerPageSession } from '@/lib/controller-auth/page'
import { hasControllerScope } from '@/lib/controller-auth/roles'
import { isControllerHost } from '@/lib/tenancy/admin-host'

// The one gate for controller.<root> › Audit: its page, its server-action loaders, and the value help and export
// served by the shared /api/admin/{filters,export} routes (so it also pins the request to the controller host).
// The caller is the controller member behind controller_sid, who needs the audit:read scope.

/** The controller scope that opens the trail. */
export const PLATFORM_AUDIT_SCOPE = 'audit:read'

export interface AuditCaller {
  id: string
  email: string | null
  role: string
  scopes?: readonly string[] | null
}

/** Who is asking: the controller member's session. */
export async function auditCaller(): Promise<AuditCaller | null> {
  const s = await controllerPageSession()
  return s ? { id: s.userId, email: s.email, role: s.role, scopes: s.scopes } : null
}

/** May they read the trail. null = allowed, else the reason. */
export function platformAuditRefusal(c: AuditCaller | null | undefined): string | null {
  if (!c) return 'credential'
  return hasControllerScope(c, PLATFORM_AUDIT_SCOPE) ? null : 'scope'
}

/** The current request's verdict: controller host, then the caller. */
export async function requestAuditRefusal(): Promise<string | null> {
  const h = await headers()
  if (!isControllerHost(h.get('x-forwarded-host') ?? h.get('host') ?? '')) return 'host'
  return platformAuditRefusal(await auditCaller())
}

export class AuditAccessError extends Error {
  constructor(public reason: string) {
    super('The platform audit trail is only available on the controller')
  }
}

export async function assertAuditAccess(): Promise<void> {
  const reason = await requestAuditRefusal()
  if (reason) throw new AuditAccessError(reason)
}
