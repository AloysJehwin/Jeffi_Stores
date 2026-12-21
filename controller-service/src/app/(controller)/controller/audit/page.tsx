import { Suspense } from 'react'
import { getTranslations } from 'next-intl/server'
import { normalizeQuery } from '@jeffi/list-filters'
import { PageBody } from '@/components/admin/kit/layout'
import { ListBusy } from '@/components/admin/kit/list-busy'
import { ListFilters } from '@/components/admin/kit/list-filters'
import { LoadingTable } from '@/components/admin/kit/skeleton'
import { EmptyState } from '@/components/admin/kit/states'
import { PLATFORM_AUDIT_ENTITY } from '@/lib/filters/entities/platform-audit'
import { PLATFORM_AUDIT_FIELDS, PLATFORM_AUDIT_KEY, PLATFORM_AUDIT_SEARCH } from '@/lib/filters/fields/platform-audit'
import { listWindow } from '@/lib/filters/window'
import { requestAuditRefusal } from '@/lib/platform-audit/access'
import { AUDIT_PAGE_SIZE, listPlatformAudit } from '@controller/lib/audit/queries'
import AuditHeader, { AUDIT_COLUMNS } from './_components/AuditHeader'
import AuditPeriod from './_components/AuditPeriod'
import AuditTimeline from './_components/AuditTimeline'

export const dynamic = 'force-dynamic'

type SP = Record<string, string | string[] | undefined>

function paramsOf(sp: SP): URLSearchParams {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(sp)) for (const x of [v].flat()) if (typeof x === 'string') p.append(k, x)
  return p
}

export default async function AuditPage({ searchParams }: { searchParams: Promise<SP> }) {
  const t = await getTranslations('controller.console')
  // Middleware and the layout already hold the controller gate; this also checks the audit:read scope.
  if (await requestAuditRefusal())
    return (
      <PageBody>
        <AuditHeader />
        <EmptyState title={t('audit.notAvailable')} body={t('audit.notAvailableBody')} />
      </PageBody>
    )
  const { q, window } = listWindow(PLATFORM_AUDIT_ENTITY, normalizeQuery(PLATFORM_AUDIT_ENTITY, paramsOf(await searchParams)))
  const query = new URLSearchParams(q).toString()
  return (
    <PageBody>
      <AuditHeader />
      <AuditPeriod />
      <ListFilters entity={PLATFORM_AUDIT_KEY} fields={PLATFORM_AUDIT_FIELDS} search={{ ...PLATFORM_AUDIT_SEARCH, placeholder: t('audit.searchPlaceholder') }} noun={t('audit.filterNoun')} period exportable />
      {/* i18n-keys: controller.console.audit.columns.* */}
      <ListBusy>
        <Suspense key={query} fallback={<LoadingTable columns={AUDIT_COLUMNS.map(c => t(`audit.columns.${c.toLowerCase()}`))} />}>
          <AuditList query={query} q={q} windowDays={window?.days ?? null} />
        </Suspense>
      </ListBusy>
    </PageBody>
  )
}

async function AuditList({ query, q, windowDays }: { query: string; q: Record<string, string>; windowDays: number | null }) {
  const { rows, total, capped } = await listPlatformAudit(q)
  return <AuditTimeline rows={rows} total={total} capped={capped} pageSize={AUDIT_PAGE_SIZE} query={query} windowDays={windowDays} />
}
