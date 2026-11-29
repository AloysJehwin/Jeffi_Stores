import 'server-only'
import { headers } from 'next/headers'
import { getAdminSession } from '@/lib/auth/admin-auth'
import { controllerRefusal } from '@/lib/auth/controller-access'
import { isControllerHost } from '@/lib/tenancy/admin-host'

// The one gate for controller.<root> › Audit: its page, its server-action loaders, and the value help and export
// served by the shared /api/admin/{filters,export} routes (so it also pins the request to the controller host).
//
// Switching to the controller's own identity (controller_users) touches only the two functions marked SWITCH:
//   auditCaller()          resolve the controller principal (member id, email, role) instead of the admin session;
//   platformAuditRefusal() hasControllerScope(caller.role, PLATFORM_AUDIT_SCOPE) instead of controllerRefusal.

/** The controller scope that opens the trail. Not enforced yet: today the controller-owner gate decides. */
export const PLATFORM_AUDIT_SCOPE = 'audit:read'

export interface AuditCaller {
  id: string
  email: string | null
  role: string
  /** Set for store-scoped admin sessions, which never pass. */
  tenantId?: string | null
  scopes: string[]
}

/** SWITCH: who is asking. Today the admin session behind controller_sid. */
export async function auditCaller(): Promise<AuditCaller | null> {
  const s = await getAdminSession()
  return s ? { id: s.adminId, email: s.email ?? null, role: s.role, tenantId: s.tenantId ?? null, scopes: s.scopes ?? [] } : null
}

/** SWITCH: may they read the trail. null = allowed, else the reason. */
export function platformAuditRefusal(c: AuditCaller | null | undefined): string | null {
  if (!c) return 'credential'
  return controllerRefusal({ email: c.email, role: c.role, tenantId: c.tenantId })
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
