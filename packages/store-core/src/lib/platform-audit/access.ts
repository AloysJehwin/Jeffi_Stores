import 'server-only'
import { headers } from 'next/headers'
import { getAdminSession } from '@/lib/auth/admin-auth'
import { controllerRefusal, type ControllerCaller } from '@/lib/auth/controller-access'
import { isControllerHost } from '@/lib/tenancy/admin-host'

// Who may read the platform audit trail (controller.<root> › Audit). Its value help and export are served by the
// shared /api/admin/{filters,export} routes, so the check also pins the request to the controller host.

/** The controller scope Team & access will grant for this page. Not enforced yet: the controller gate decides. */
export const PLATFORM_AUDIT_SCOPE = 'audit:read'

export type AuditCaller = ControllerCaller & { scopes?: string[] }

/** null = allowed. The one hook for controller roles: swap the body for a check of PLATFORM_AUDIT_SCOPE. */
export function platformAuditRefusal(c: AuditCaller | null | undefined): string | null {
  return controllerRefusal(c)
}

/** The current request's verdict: controller host, then the signed-in caller. */
export async function requestAuditRefusal(): Promise<string | null> {
  const h = await headers()
  if (!isControllerHost(h.get('x-forwarded-host') ?? h.get('host') ?? '')) return 'host'
  const s = await getAdminSession()
  return platformAuditRefusal(s && { email: s.email, role: s.role, tenantId: s.tenantId, scopes: s.scopes })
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
