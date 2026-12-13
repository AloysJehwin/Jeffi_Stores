'use client'

import { useState, useCallback, useEffect } from 'react'
import { useTranslations } from 'next-intl'
import type { AnalyticsRange } from '@/lib/queries'
import type { CrmInsights as CrmInsightsData, CrmSegment } from '@/lib/shared/crm-insights-shared'
import { CRM_SEGMENT_KEYS } from '@/lib/shared/crm-insights-shared'
import AdminSelect from '@/components/admin/AdminSelect'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import GrowthRetentionCard from './GrowthRetentionCard'
import EconomicsCard from './EconomicsCard'
import HealthFactorsCard from './HealthFactorsCard'
import ServiceCard from './ServiceCard'
import ReachCard from './ReachCard'
import IntentCard from './IntentCard'
import WorkloadCard from './WorkloadCard'
import B2bCard from './B2bCard'
import GeographyCard from './GeographyCard'

const RANGES: AnalyticsRange[] = ['today', '7d', '30d', '90d', 'month', 'year']

export default function CrmInsights({
  initial,
  syncRange,
}: {
  initial: CrmInsightsData
  /** Follows the overview period when it maps onto a range. */
  syncRange?: AnalyticsRange | null
}) {
  const t = useTranslations('admin.customers')
  const [data, setData] = useState<CrmInsightsData>(initial)
  const [range, setRange] = useState<AnalyticsRange>(initial.range)
  const [segment, setSegment] = useState<CrmSegment>(initial.segment)
  const [loading, setLoading] = useState(false)

  const refetch = useCallback(async (r: AnalyticsRange, seg: CrmSegment) => {
    setLoading(true)
    try {
      const res = await fetch(`/api/admin/crm/insights?range=${r}&segment=${seg}`, { credentials: 'include' })
      if (res.ok) setData(await res.json())
    } catch {
      /* keep previous data */
    } finally {
      setLoading(false)
    }
  }, [])

  const changeRange = useCallback(
    (r: AnalyticsRange) => {
      if (r === range || loading) return
      setRange(r)
      refetch(r, segment)
    },
    [range, segment, loading, refetch]
  )

  useEffect(() => {
    if (!syncRange || syncRange === range) return
    setRange(syncRange)
    refetch(syncRange, segment)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncRange])

  const changeSegment = useCallback(
    (seg: CrmSegment) => {
      if (seg === segment || loading) return
      setSegment(seg)
      refetch(range, seg)
    },
    [range, segment, loading, refetch]
  )

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SegmentedControl
          ariaLabel={t('crm.insights.dateRange')}
          // i18n-keys: admin.customers.crm.range.*
          options={RANGES.map(r => ({ value: r, label: t(`crm.range.${r}`) }))}
          value={range}
          onChange={changeRange}
          className={`self-start ${loading ? 'pointer-events-none opacity-50' : ''}`}
        />
        <AdminSelect
          value={segment}
          onChange={v => changeSegment(v as CrmSegment)}
          disabled={loading}
          sm
          className="self-start"
          ariaLabel={t('crm.insights.segment')}
          // i18n-keys: admin.customers.crm.segment.*
          options={[
            { value: 'all', label: t('crm.insights.allCustomers') },
            ...CRM_SEGMENT_KEYS.map(k => ({ value: k as CrmSegment, label: t(`crm.segment.${k}`) })),
          ]}
        />
      </div>

      <div className={`space-y-5 transition-opacity ${loading ? 'opacity-60' : ''}`}>
        <GrowthRetentionCard growth={data.growth} cohorts={data.cohorts} />
        <EconomicsCard
          economics={data.economics}
          aovBySegment={data.aovBySegment}
          returnRateBySegment={data.returnRateBySegment}
        />
        <HealthFactorsCard health={data.health} transitions={data.healthTransitions} gains={data.healthGains} />
        <ServiceCard service={data.service} lowReviews={data.lowReviews} />
        <ReachCard reach={data.reach} />
        <IntentCard intent={data.intent} topSearches={data.topSearches} />
        <WorkloadCard
          workload={data.workload}
          tasksByAssignee={data.tasksByAssignee}
          notesPerWeek={data.notesPerWeek}
        />
        <B2bCard b2b={data.b2b} />
        <GeographyCard states={data.geographyStates} cities={data.geographyCities} />
      </div>
    </div>
  )
}
