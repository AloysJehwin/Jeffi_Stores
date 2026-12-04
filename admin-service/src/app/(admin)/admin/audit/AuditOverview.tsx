'use client'

import { PageInsights } from '@/components/admin/insights'
import { AUDIT_INSIGHTS } from './audit-insights'
import {
  usePeriod,
  PeriodBar,
  useOverviewData,
  AttentionList,
  type AttentionItem,
} from '@/components/admin/overview/kit'
import { Kpi, KpiGrid, Section, count } from '@/components/admin/channels/ui'
import { formatKpi, type OverviewKpi } from '@/lib/overviews/ops-kpi'
import { ap } from '@/lib/shared/admin-path'
import { ListFilters, useFilterQuery } from '@/components/admin/kit/list-filters'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { AUDIT_FIELDS, AUDIT_SEARCH } from '@/lib/filters/fields/audit'
import { AuditOverviewSkeleton } from './AuditLoadingParts'

interface Data {
  kpis: OverviewKpi[]
  by_admin: { admin_id: string | null; name: string; actions: number; risky: number }[]
  by_action: { action: string; actions: number }[]
  attention: AttentionItem[]
  filtered?: boolean
}

// Audit overview: actions by member and type, risky actions, failed sign-ins.
export default function AuditOverview() {
  const [period, setPeriod] = usePeriod()
  const canExport = useCanWrite('audit')
  // KPIs and lists follow the audit list's filters; the PeriodBar owns from / to.
  const filters = useFilterQuery(AUDIT_FIELDS, { omit: ['from', 'to'] })
  const { data, error, loading, reload } = useOverviewData<Data>(
    `/api/admin/audit/overview?from=${period.from}&to=${period.to}${filters ? `&${filters}` : ''}`
  )
  // Links into the list keep this period.
  const href = (h: string) => ap(h.startsWith('/admin/audit?') ? `${h}&from=${period.from}&to=${period.to}` : h)
  return (
    <div className="space-y-3">
      <PeriodBar value={period} onChange={setPeriod} onRefresh={reload} busy={loading} actions={<PageInsights config={AUDIT_INSIGHTS} />} />
      <ListFilters
        entity="audit"
        fields={AUDIT_FIELDS}
        search={AUDIT_SEARCH}
        period
        noun="Events"
        exportable={canExport}
      />
      {data?.filtered && (
        <p className="text-xs text-foreground-muted">Filtered to the matching events; failed sign-ins are not.</p>
      )}
      {error && <p className="text-sm text-red-500">{error}</p>}
      {loading && <AuditOverviewSkeleton />}
      {data && (
        <>
          <KpiGrid>
            {data.kpis.map(k => (
              <Kpi
                key={k.key}
                label={k.label}
                value={formatKpi(k.value, k.format)}
                delta={k.delta}
                invert={k.invert}
                sub={k.sub}
              />
            ))}
          </KpiGrid>
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            <AttentionList items={data.attention.map(a => ({ ...a, href: a.href && href(a.href) }))} />
            <Section title="By member">
              <ul className="space-y-1.5 text-sm">
                {data.by_admin.map(r => (
                  <li key={r.admin_id ?? 'system'} className="flex justify-between gap-2">
                    <span className="truncate" title={r.name}>{r.name}</span>
                    <span className="shrink-0 tabular-nums text-foreground-muted">
                      {count(r.actions)}
                      {r.risky ? ` (${count(r.risky)} risky)` : ''}
                    </span>
                  </li>
                ))}
                {data.by_admin.length === 0 && <li className="text-foreground-muted">No actions in this period.</li>}
              </ul>
            </Section>
            <Section title="By action">
              <ul className="space-y-1.5 text-sm">
                {data.by_action.map(r => (
                  <li key={r.action} className="flex justify-between gap-2">
                    <span className="capitalize truncate" title={r.action.replace(/_/g, ' ')}>{r.action.replace(/_/g, ' ')}</span>
                    <span className="shrink-0 tabular-nums text-foreground-muted">{count(r.actions)}</span>
                  </li>
                ))}
                {data.by_action.length === 0 && <li className="text-foreground-muted">No actions in this period.</li>}
              </ul>
            </Section>
          </div>
        </>
      )}
    </div>
  )
}
