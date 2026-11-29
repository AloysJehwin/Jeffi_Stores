import 'server-only'
import type { NextRequest } from 'next/server'
import { logAdminAudit } from '@/lib/shared/admin-audit'
import type { InfraActor } from './access'

// Every Clouds & nodes action is recorded here and only here, so it moves to the controller's own audit table in one
// place. Today: admin_audit_log, entity provisioning_job, action 'update', metadata.op = the operation.

export interface InfraAuditEntry {
  op: 'retry' | 'cancel'
  jobId: string
  tenantId: string
  slug: string
  summary: string
  detail?: Record<string, unknown>
}

export async function auditInfrastructure(actor: InfraActor, entry: InfraAuditEntry, request?: NextRequest | null): Promise<void> {
  await logAdminAudit({
    adminId: actor.id,
    action: 'update',
    entityType: 'provisioning_job',
    entityId: entry.jobId,
    summary: entry.summary,
    metadata: { op: entry.op, tenantId: entry.tenantId, slug: entry.slug, by: actor.email, ...entry.detail },
    request: request ?? null,
  })
}
