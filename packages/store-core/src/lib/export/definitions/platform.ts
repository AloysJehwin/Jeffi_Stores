import 'server-only'
import { PLATFORM_AUDIT_ENTITY } from '@/lib/filters/entities/platform-audit'
import { AuditAccessError, assertAuditAccess } from '@/lib/platform-audit/access'
import type { ExportDefinition } from '../define'
import { entityExport } from '../entity'
import { ExportError } from '../pipeline'

// Controller exports. The platform audit trail is a filter-registry list, exported here rather than by the
// registry so its access check runs while the request is still in scope: the rows are read after the handler
// returns, so the entity's own context guard (which reads the request) is left off the batches.

const base = entityExport(
  { ...PLATFORM_AUDIT_ENTITY, context: undefined },
  {
    title: 'Platform audit trail',
    columns: {
      date: { type: 'datetime', id: true },
      source: { id: true },
      summary: { width: 2.5 },
      actor_email: { optional: true },
      fields: { optional: true, width: 1.5 },
      ip: { optional: true },
    },
    include: ['source'],
    includeLabels: { source: 'Sources' },
  }
)

async function guard(): Promise<void> {
  try {
    await assertAuditAccess()
  } catch (err) {
    if (err instanceof AuditAccessError) throw new ExportError(err.message, 403)
    throw err
  }
}

export const PLATFORM_AUDIT_EXPORT: ExportDefinition = {
  ...base,
  count: async ctx => {
    await guard()
    return base.count ? base.count(ctx) : null
  },
  sections: async ctx => {
    await guard()
    return base.sections(ctx)
  },
}

export const PLATFORM_EXPORTS: ExportDefinition[] = [PLATFORM_AUDIT_EXPORT]
