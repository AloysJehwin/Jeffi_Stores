'use client'

import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { Badge, Kpi, Section, when } from '@/components/admin/channels/ui'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import { delta } from '@/lib/overview/period'
import type { AttentionItem } from '@/components/admin/overview/kit'
import { OverviewTab } from '../../products/_components/catalog-overview'
import InflationOverviewSkeleton from './InflationOverviewSkeleton'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'
import { useStoreConfig } from '@/contexts/StoreConfigContext'

interface RunStats {
  runs: number
  rollbacks: number
  products: number
  categories: number
  avgChange: number | null
}

interface Run {
  id: string
  categoryName: string
  percentage: number | null
  products: number
  by: string | null
  at: string | null
  isRollback: boolean
  rolledBackAt: string | null
}

interface InflationOverviewData {
  current: RunStats
  previousStats: RunStats
  lastRun: Run | null
  recent: Run[]
  staleCount: number
  attention: AttentionItem[]
}

const percent = (v: number | null) => (v == null ? '-' : `${v > 0 ? '+' : ''}${v.toFixed(2)}%`)

export default function InflationOverview() {
  const { count } = useStoreKpiFormats()
  const tz = useStoreConfig().region?.timeZone
  const t = useTranslations('admin.commerce')
  const formatters = useStoreFormatters()
  return (
    <OverviewTab<InflationOverviewData>
      endpoint="/api/admin/inflation/overview"
      skeleton={<InflationOverviewSkeleton />}
      kpis={d => (
        <>
          <Kpi
            key="runs"
            label={t('inflation.kpi.runs')}
            value={count(d.current.runs)}
            delta={delta(d.current.runs, d.previousStats.runs)}
            sub={t('inflation.categoriesCount', { count: count(d.current.categories) })}
          />
          <Kpi
            key="products_affected"
            label={t('inflation.kpi.productsAffected')}
            value={count(d.current.products)}
            delta={delta(d.current.products, d.previousStats.products)}
            highlight
          />
          <Kpi key="average_change" label={t('inflation.kpi.averageChange')} value={percent(d.current.avgChange)} sub={t('inflation.perProduct')} />
          <Kpi key="rolled_back" label={t('inflation.rolledBack')} value={count(d.current.rollbacks)} />
          <Kpi
            key="last_run"
            label={t('inflation.kpi.lastRun')}
            value={
              d.lastRun?.at
                ? formatters.date(d.lastRun.at, { day: 'numeric', month: 'short', year: 'numeric' })
                : t('inflation.never')
            }
            sub={d.lastRun ? `${d.lastRun.categoryName} ${percent(d.lastRun.percentage)}` : undefined}
          />
          <Kpi key="not_repriced" label={t('inflation.kpi.notRepriced')} value={count(d.staleCount)} sub={t('inflation.staleSub')} />
        </>
      )}
      extra={d => (
        <Section title={t('inflation.recentRuns')}>
          <Table
            rows={d.recent}
            rowKey={r => r.id}
            empty={t('inflation.noRuns')}
            cols={[
              { key: 'cat', label: t('inflation.col.category'), render: r => r.categoryName },
              { key: 'pct', label: t('inflation.col.change'), num: true, render: r => percent(r.percentage) },
              { key: 'n', label: t('inflation.col.products'), num: true, render: r => count(r.products) },
              {
                key: 'state',
                label: t('inflation.col.state'),
                render: r =>
                  r.isRollback ? (
                    <Badge tone="amber">{t('inflation.rollback')}</Badge>
                  ) : r.rolledBackAt ? (
                    <Badge>{t('inflation.rolledBack')}</Badge>
                  ) : (
                    <Badge tone="green">{t('inflation.appliedState')}</Badge>
                  ),
              },
              { key: 'at', label: t('inflation.col.when'), render: r => when(r.at, tz) },
            ]}
          />
        </Section>
      )}
    />
  )
}
