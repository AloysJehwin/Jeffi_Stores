'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { PageInsights } from '@/components/admin/insights'
import { shelvingInsights } from './shelving-insights'
import {
  usePeriod,
  PeriodBar,
  useOverviewData,
  AttentionList,
  type AttentionItem,
} from '@/components/admin/overview/kit'
import { Kpi } from '@/components/admin/channels/ui'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'
import type { OverviewKpi } from '@/lib/overviews/ops-kpi'
import { ap } from '@/lib/shared/admin-path'
import ShelvingOverviewSkeleton from './ShelvingOverviewSkeleton'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

// Shelving overview: locations, utilisation and unshelved stock.
export default function ShelvingOverview() {
  const t = useTranslations('admin.commerce')
  const { formatKpi } = useStoreKpiFormats()
  const insights = useMemo(() => shelvingInsights(t), [t])
  const [period, setPeriod] = usePeriod()
  const { data, error, loading, reload } = useOverviewData<{ kpis: OverviewKpi[]; attention: AttentionItem[] }>(
    `/api/admin/shelving/overview?from=${period.from}&to=${period.to}`
  )
  return (
    <div className="space-y-3">
      <PeriodBar value={period} onChange={setPeriod} onRefresh={reload} busy={loading} actions={<PageInsights config={insights} />} />
      {error && <p className="[overflow-wrap:anywhere] text-sm text-red-500">{error}</p>}
      {loading && !data && <ShelvingOverviewSkeleton />}
      {data && (
        <>
          <WidgetArea area="shelving.overview.kpis">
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
          </WidgetArea>
          <WidgetArea area="shelving.overview.attention" kind="blocks" cols={1}>
          <AttentionList items={data.attention.map(a => ({ ...a, href: a.href && ap(a.href) }))} />
          </WidgetArea>
        </>
      )}
    </div>
  )
}
