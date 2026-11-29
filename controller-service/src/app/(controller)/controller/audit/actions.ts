'use server'

import { normalizeQuery } from '@jeffi/list-filters'
import { PLATFORM_AUDIT_ENTITY } from '@/lib/filters/entities/platform-audit'
import { withDefaultWindow } from '@/lib/filters/window'
import { assertAuditAccess } from '@/lib/platform-audit/access'
import { getPlatformAuditEvent, listPlatformAuditRows, type AuditDetail, type AuditRow } from '@controller/lib/audit/queries'

// Loaders for the Audit page: later pages of the timeline (appended on scroll, the URL untouched) and one event's
// full detail when a row is expanded. Arguments come from the browser: the query is re-validated here.

export async function loadAuditPage(query: string, page: number): Promise<{ rows: AuditRow[] }> {
  await assertAuditAccess()
  const q = withDefaultWindow(PLATFORM_AUDIT_ENTITY, normalizeQuery(PLATFORM_AUDIT_ENTITY, new URLSearchParams(String(query ?? '').slice(0, 4000))))
  return { rows: await listPlatformAuditRows(q, Number(page)) }
}

export async function loadAuditEvent(id: string): Promise<AuditDetail | null> {
  await assertAuditAccess()
  return getPlatformAuditEvent(String(id ?? '').slice(0, 200))
}
