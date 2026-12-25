'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { PageInsights, weekdaySection, weeklySection, type InsightsConfig } from '@/components/admin/insights'
import { TEAM_INSIGHTS } from './team-insights'
import {
  usePeriod,
  PeriodBar,
  useOverviewData,
  AttentionList,
  type AttentionItem,
} from '@/components/admin/overview/kit'
import { Kpi } from '@/components/admin/channels/ui'
import type { OverviewKpi } from '@/lib/overviews/ops-kpi'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'
import { ap } from '@/lib/shared/admin-path'
import TeamOverviewSkeleton from './TeamOverviewSkeleton'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

// Team overview: members, activity, sign-ins and MFA coverage.
export default function TeamOverview() {
  const { formatKpi } = useStoreKpiFormats()
  const t = useTranslations('admin.core')
  const insights = useMemo<InsightsConfig>(() => ({
    ...TEAM_INSIGHTS,
    title: t('team.insights.title'),
    copy: { ...TEAM_INSIGHTS.copy, subject: t('team.insights.subject'), unit: t('team.insights.unit'), noun: t('team.insights.noun'), empty: t('team.insights.empty') },
    sections: [weekdaySection({ title: t('team.insights.weekday') }), weeklySection({ title: t('team.insights.weekly'), half: true })],
  }), [t])
  const [period, setPeriod] = usePeriod()
  const { data, error, loading, reload } = useOverviewData<{ kpis: OverviewKpi[]; attention: AttentionItem[] }>(
    `/api/admin/team/overview?from=${period.from}&to=${period.to}`
  )
  return (
    <div className="space-y-3">
      <PeriodBar value={period} onChange={setPeriod} onRefresh={reload} busy={loading} actions={<PageInsights config={insights} />} />
      {error && <p className="[overflow-wrap:anywhere] text-sm text-red-500">{error}</p>}
      {loading && <TeamOverviewSkeleton />}
      {data && (
        <WidgetArea area="team.overview.attention" kind="blocks" cols={2} className="grid grid-cols-1 gap-3 max-md:gap-4 lg:grid-cols-2">
          <WidgetArea area="team.overview.kpis" className="grid grid-cols-2 gap-3">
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
          <AttentionList items={data.attention.map(a => ({ ...a, href: a.href && ap(a.href) }))} />
        </WidgetArea>
      )}
    </div>
  )
}
