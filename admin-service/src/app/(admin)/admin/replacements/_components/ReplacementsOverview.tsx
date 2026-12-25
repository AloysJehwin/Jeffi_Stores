'use client'

import { useTranslations } from 'next-intl'
import { Kpi, Banner, Section, pct } from '@/components/admin/channels/ui'
import { PageInsights } from '@/components/admin/insights'
import { useReplacementsInsights } from './replacements-insights'
import { AttentionList, PeriodBar, useOverviewData, usePeriod } from '@/components/admin/overview/kit'
import { delta } from '@/lib/overview/period'
import { ListFilters, useFilterQuery } from '@/components/admin/kit'
import { REPLACEMENT_FIELDS, REQUEST_SEARCH } from '@/lib/filters/fields/returns'
import { BreakdownBars, fmtDays, withAp } from '../../orders/_components/overview-shared'
import type { ReturnsData } from '../../returns/_components/ReturnsOverview'
import ReplacementsOverviewSkeleton from './ReplacementsOverviewSkeleton'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'

const REASON_KEYS: Record<string, string> = {
  defective: 'defective',
  wrong_item: 'wrongItem',
  not_as_described: 'notAsDescribed',
  damaged: 'damaged',
  other: 'other',
}

export default function ReplacementsOverview() {
  const { count } = useStoreKpiFormats()
  const t = useTranslations('admin.commerce')
  const insights = useReplacementsInsights()
  const [period, setPeriod] = usePeriod()
  // The strip follows the list's filters; the PeriodBar owns from / to.
  const filters = useFilterQuery(REPLACEMENT_FIELDS, { omit: ['from', 'to'] })
  const { data, error, loading, reload } = useOverviewData<ReturnsData>(
    `/api/admin/replacements/overview?from=${period.from}&to=${period.to}${filters ? `&${filters}` : ''}`
  )
  const c = data?.kpis.current
  const p = data?.kpis.previous
  return (
    <div className="space-y-4">
      <PeriodBar value={period} onChange={setPeriod} onRefresh={reload} busy={loading} actions={<PageInsights config={insights} />} />
      <ListFilters
        entity="replacements"
        fields={REPLACEMENT_FIELDS}
        search={REQUEST_SEARCH}
        period
        noun={t('replacements.title')}
        tab="overview"
        exportable
      />
      {error && <Banner ok={false}>{error}</Banner>}
      {loading && !data ? (
        <ReplacementsOverviewSkeleton />
      ) : data && c && p ? (
        <>
          <WidgetArea area="replacements.overview.kpis" outside className="grid gap-3 grid-cols-2 [&>*:last-child:nth-child(odd)]:col-span-2 sm:[&>*:last-child:nth-child(odd)]:col-span-1 md:grid-cols-3 xl:grid-cols-5">
            <Kpi label={t('returns.cols.requests')} value={count(c.requests)} delta={delta(c.requests, p.requests)} invert />
            <Kpi
              label={t('replacements.overview.rate')}
              value={pct(c.rate)}
              delta={delta(c.rate, p.rate)}
              invert
              sub={t('returns.overview.ofDelivered', { count: count(c.delivered) })}
            />
            <Kpi
              label={t('returns.overview.openNow')}
              value={count(data.snapshot.open)}
              sub={t('replacements.overview.waitingSub', { count: data.snapshot.pendingApproval, shown: count(data.snapshot.pendingApproval) })}
            />
            <Kpi label={t('replacements.overview.closed')} value={count(c.completed)} delta={delta(c.completed, p.completed)} />
            <Kpi label={t('returns.overview.timeToClose')} value={fmtDays(c.closeDays, t)} delta={delta(c.closeDays, p.closeDays)} invert />
          </WidgetArea>
          <WidgetArea area="replacements.overview.charts" kind="blocks" cols={2} className="grid grid-cols-1 gap-3 max-md:gap-4 lg:grid-cols-2">
            <AttentionList items={withAp(data.attention)} title={t('returns.overview.needsAttention')} empty={t('returns.overview.nothingNeedsAttention')} />
            <Section title={t('returns.overview.byReason')}>
              {/* i18n-keys: admin.commerce.returns.reason.* */}
              <BreakdownBars rows={data.byReason.map(r => ({ label: REASON_KEYS[r.reason] ? t(`returns.reason.${REASON_KEYS[r.reason]}`) : r.label, value: r.count }))} />
            </Section>
          </WidgetArea>
        </>
      ) : null}
    </div>
  )
}
