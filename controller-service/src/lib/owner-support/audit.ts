import type { NextRequest } from 'next/server'
import { logAdminAudit, type AuditAction } from '@/lib/shared/admin-audit'
import type { SupportPrincipal } from './access'

// Every Support audit entry goes through here. TODO(controller_users): write to the controller audit table once the
// controller identity branch merges; today it is admin_audit_log keyed on the admin session's id.

export interface SupportAuditEntry {
  action: AuditAction
  entityType: 'owner_support_conversation' | 'owner_support_canned_reply' | 'tenant'
  entityId: string
  summary: string
  diff?: Record<string, { from: unknown; to: unknown }> | null
  metadata?: Record<string, unknown>
}

export async function auditSupport(p: SupportPrincipal, e: SupportAuditEntry, request?: NextRequest | null): Promise<void> {
  await logAdminAudit({
    adminId: p.adminId,
    action: e.action,
    entityType: e.entityType,
    entityId: e.entityId,
    summary: e.summary,
    diff: e.diff ?? null,
    metadata: { ...(e.metadata ?? {}), source: 'support', ...(p.controllerUserId ? { controllerUserId: p.controllerUserId } : {}) },
    request: request ?? null,
  })
}
