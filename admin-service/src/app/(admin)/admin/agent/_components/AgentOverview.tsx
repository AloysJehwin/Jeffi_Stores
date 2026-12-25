'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { PageInsights } from '@/components/admin/insights'
import { agentInsights } from './agent-insights'
import {
  usePeriod,
  PeriodBar,
  useOverviewData,
  AttentionList,
  type AttentionItem,
} from '@/components/admin/overview/kit'
import { Kpi, Section, Table } from '@/components/admin/channels/ui'
import { formatKpi, type OverviewKpi } from '@/lib/overviews/ops-kpi'
import { ap } from '@/lib/shared/admin-path'
import { LoadingKpis, LoadingSection, LoadingTable } from '@/components/admin/kit/skeleton'
import { LoadingAttention } from '../../products/_components/loading-parts'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'

// i18n-keys: admin.customers.agent.overview.kpi.*
const KPIS = ['conversations', 'prompts', 'tools', 'actions', 'pending', 'spend']

interface Data {
  kpis: OverviewKpi[]
  top_tools: { tool: string; calls: number; errors: number }[]
  attention: AttentionItem[]
}

// Agent usage strip: conversations, tool calls, actions, approvals and agent spend.
export default function AgentOverview() {
  const t = useTranslations('admin.customers')
  const { count } = useStoreKpiFormats()
  const insights = useMemo(() => agentInsights(t), [t])
  const calls = t('agent.overview.calls')
  const errors = t('agent.overview.errors')
  const [period, setPeriod] = usePeriod()
  const { data, error, loading, reload } = useOverviewData<Data>(
    `/api/admin/agent/overview?from=${period.from}&to=${period.to}`
  )
  return (
    <div className="space-y-3">
      <PeriodBar value={period} onChange={setPeriod} onRefresh={reload} busy={loading} actions={<PageInsights config={insights} />} />
      {error && <p className="[overflow-wrap:anywhere] text-sm text-red-500">{error}</p>}
      {loading && (
        <>
          <LoadingKpis labels={KPIS.map(key => t(`agent.overview.kpi.${key}`))} />
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <LoadingAttention />
            <LoadingSection title={t('agent.overview.toolsUsed')}>
              <LoadingTable columns={[t('agent.overview.tool'), calls, errors]} numeric={[calls, errors]} rows={5} bare />
            </LoadingSection>
          </div>
        </>
      )}
      {data && (
        <>
          <WidgetArea area="agent.overview.kpis">
            {data.kpis.map(k => (
              <Kpi
                key={k.key}
                label={t.has(`agent.overview.kpi.${k.key}`) ? t(`agent.overview.kpi.${k.key}`) : k.label}
                value={formatKpi(k.value, k.format)}
                delta={k.delta}
                invert={k.invert}
                sub={k.sub}
              />
            ))}
          </WidgetArea>
          <WidgetArea area="agent.overview.attention" kind="blocks" cols={2} className="grid grid-cols-1 gap-3 max-md:gap-4 lg:grid-cols-2">
            <AttentionList items={data.attention.map(a => ({ ...a, href: a.href && ap(a.href) }))} />
            <Section title={t('agent.overview.toolsUsed')}>
              <Table
                rows={data.top_tools}
                rowKey={r => r.tool}
                empty={t('agent.overview.noCalls')}
                cols={[
                  { key: 'tool', label: t('agent.overview.tool'), render: r => <span className="font-mono text-xs">{r.tool}</span> },
                  { key: 'calls', label: calls, num: true, render: r => count(r.calls), sort: r => r.calls },
                  { key: 'errors', label: errors, num: true, render: r => count(r.errors), sort: r => r.errors },
                ]}
              />
            </Section>
          </WidgetArea>
        </>
      )}
    </div>
  )
}
