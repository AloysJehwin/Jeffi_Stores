import 'server-only'
import { PLATFORM_AUDIT_ENTITY } from '@/lib/filters/entities/platform-audit'
import { OUTREACH_CONTACTS_ENTITY } from '@/lib/filters/entities/outreach-contacts'
import { OutreachAccessError, assertOutreachAccess } from '@/lib/filters/outreach-access'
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

// Outreach contacts: same split as the audit trail (guard runs in the request, not in the row batches). Phone is masked.
const contactsBase = entityExport(
  { ...OUTREACH_CONTACTS_ENTITY, context: undefined },
  {
    title: 'Outreach contacts',
    columns: { business: { id: true }, attempts: { type: 'int', total: null }, next_attempt: { type: 'text' }, added: { type: 'text' } },
    include: ['status', 'language'],
    includeLabels: { status: 'Statuses', language: 'Languages' },
  }
)

async function contactsGuard(): Promise<void> {
  try {
    await assertOutreachAccess()
  } catch (err) {
    if (err instanceof OutreachAccessError) throw new ExportError(err.message, 403)
    throw err
  }
}

export const OUTREACH_CONTACTS_EXPORT: ExportDefinition = {
  ...contactsBase,
  count: async ctx => {
    await contactsGuard()
    return contactsBase.count ? contactsBase.count(ctx) : null
  },
  sections: async ctx => {
    await contactsGuard()
    return contactsBase.sections(ctx)
  },
}

export const PLATFORM_EXPORTS: ExportDefinition[] = [PLATFORM_AUDIT_EXPORT, OUTREACH_CONTACTS_EXPORT]
