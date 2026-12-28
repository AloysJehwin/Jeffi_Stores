import type { NextRequest } from 'next/server'
import { controllerAudit } from '@/lib/controller-auth/audit'
import type { SupportPrincipal } from './access'

// Every Support audit entry goes through here: controller_audit_log keyed on the controller member who acted.

export interface SupportAuditEntry {
  action: string
  entityType: 'owner_support_conversation' | 'owner_support_canned_reply' | 'tenant' | 'team_wa_conversation' | 'support_incident'
  entityId: string
  summary: string
  diff?: Record<string, { from: unknown; to: unknown }> | null
  metadata?: Record<string, unknown>
}

export async function auditSupport(p: SupportPrincipal, e: SupportAuditEntry, request?: NextRequest | null): Promise<void> {
  await controllerAudit({
    actorId: p.controllerUserId,
    actorEmail: p.email,
    action: e.action,
    entityType: e.entityType,
    entityId: e.entityId,
    summary: e.summary,
    metadata: { ...(e.metadata ?? {}), ...(e.diff ? { diff: e.diff } : {}), source: 'support' },
    request: request ?? null,
  })
}
