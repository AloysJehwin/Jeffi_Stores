'use client'

import { useTranslations } from 'next-intl'
import { PageInsights } from '@/components/admin/insights'
import { tasksInsights } from './tasks-insights'
import {
  usePeriod,
  PeriodBar,
  useOverviewData,
  AttentionList,
  type AttentionItem,
} from '@/components/admin/overview/kit'
import { Kpi, Section, Table } from '@/components/admin/channels/ui'
import type { OverviewKpi } from '@/lib/overviews/ops-kpi'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'
import { ap } from '@/lib/shared/admin-path'
import { ListFilters, useFilterQuery } from '@/components/admin/kit/list-filters'
import { TASK_FIELDS, TASK_SEARCH } from '@/lib/filters/fields/tasks'
import { TasksOverviewSkeleton } from './TasksLoadingParts'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

// The list's filters bar, without its My tasks / Open presets (the overview covers the whole team).
const OVERVIEW_FIELDS = TASK_FIELDS.filter(f => f.key !== 'scope' && f.key !== 'status')

interface Data {
  kpis: OverviewKpi[]
  by_assignee: {
    admin_id: string | null
    name: string
    open: number
    overdue: number
    completed: number
    hours: number | null
  }[]
  attention: AttentionItem[]
}

// Tasks overview: open, overdue, throughput and load by assignee.
export default function TasksOverview() {
  const { formatKpi, count } = useStoreKpiFormats()
  const t = useTranslations('admin.customers')
  const [period, setPeriod] = usePeriod()
  const filters = useFilterQuery(OVERVIEW_FIELDS, { search: TASK_SEARCH.param, omit: ['from', 'to'] })
  const { data, error, loading, reload } = useOverviewData<Data>(
    `/api/admin/tasks/overview?from=${period.from}&to=${period.to}${filters ? `&${filters}` : ''}`
  )
  return (
    <div className="space-y-3">
      <PeriodBar value={period} onChange={setPeriod} onRefresh={reload} busy={loading} actions={<PageInsights config={tasksInsights(t)} />} />
      <ListFilters entity="tasks" fields={OVERVIEW_FIELDS} search={TASK_SEARCH} noun={t('tasks.noun')} tab="overview" period />
      {error && <p className="[overflow-wrap:anywhere] text-sm text-red-500">{error}</p>}
      {loading && <TasksOverviewSkeleton />}
      {data && (
        <>
          <WidgetArea area="tasks.overview.kpis">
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
          <WidgetArea area="tasks.overview.attention" kind="blocks" cols={2} className="grid grid-cols-1 gap-3 max-md:gap-4 md:grid-cols-2">
            <AttentionList items={data.attention.map(a => ({ ...a, href: a.href && ap(a.href) }))} />
            <Section title={t('tasks.overview.byAssignee')}>
              <Table
                rows={data.by_assignee}
                rowKey={r => r.admin_id ?? 'none'}
                empty={t('tasks.overview.empty')}
                cols={[
                  { key: 'name', label: t('tasks.col.assignee'), wrap: true, render: r => r.name },
                  { key: 'open', label: t('tasks.col.open'), num: true, render: r => count(r.open), sort: r => r.open },
                  { key: 'overdue', label: t('tasks.col.overdue'), num: true, render: r => count(r.overdue), sort: r => r.overdue },
                  { key: 'done', label: t('tasks.col.done'), num: true, hideUnder: 'sm', render: r => count(r.completed), sort: r => r.completed },
                  {
                    key: 'time',
                    label: t('tasks.col.avgTime'),
                    hideUnder: 'sm',
                    num: true,
                    render: r => formatKpi(r.hours, 'hours'),
                    sort: r => r.hours ?? -1,
                  },
                ]}
              />
            </Section>
          </WidgetArea>
        </>
      )}
    </div>
  )
}
