'use client'

import { ExportButton } from '@/components/admin/export/ExportButton'
import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { PageInsights } from '@/components/admin/insights'
import { aiCostsInsights } from './ai-costs-insights'
import { Banner, Kpi, Section, type Col } from '@/components/admin/channels/ui'
import { formatPlatformMoney } from '@/hooks/usePlatformMoney'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import { PeriodBar, useOverviewData, usePeriod } from '@/components/admin/overview/kit'
import { AiCostsTabSkeleton } from './FinanceSkeletons'
import { delta } from '@/lib/overview/period'
import { aiCapabilityText, aiFeatureText, aiProviderLabel } from '@/lib/ai/feature-labels'
import { KeyedTrendCard, MixDonutCard, type TrendPoint } from '@/components/admin/kit/charts'
import { SplitRow } from '@/components/admin/kit'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'

// Jeffi's charges, in rupees for every store.
const money = (v: number | null | undefined, digits = 0) => (v == null || !Number.isFinite(v) ? '-' : formatPlatformMoney(v, { fractionDigits: digits }))

type Totals = { calls: number; price_inr: number; failed: number; unpaid: number }
type Grouped = { key: string; calls: number; price_inr: number; failed: number }
type AiCosts = {
  range: { from: string; to: string }
  bucket: 'day' | 'week' | 'month'
  current: Totals
  previous: Totals
  by_capability: Grouped[]
  by_provider: Grouped[]
  by_feature: Grouped[]
  providers: string[]
  series: TrendPoint[]
  top_refs: { ref: string; feature: string; calls: number; price_inr: number }[]
}

const CAP_COLOR: Record<string, string> = {
  text: 'rgb(59 130 246)',
  embed: 'rgb(100 116 139)',
  vision: 'rgb(168 85 247)',
  image: 'rgb(16 185 129)',
  video: 'rgb(234 179 8)',
}

export function AiCostsTab() {
  const t = useTranslations('admin.commerce')
  const insights = useMemo(() => aiCostsInsights(t), [t])
  const [period, setPeriod] = usePeriod('30d')
  const { data, error, loading, reload } = useOverviewData<AiCosts>(`/api/admin/financial/ai-costs?from=${period.from}&to=${period.to}`)

  return (
    <div className="space-y-5 max-md:space-y-4">
      <PeriodBar value={period} onChange={setPeriod} onRefresh={reload} busy={loading} actions={<><PageInsights config={insights} /><ExportButton exportKey="financial.ai-costs" range={period} /></>} />
      {error && <Banner ok={false}>{error}</Banner>}
      {loading && !data ? <AiCostsTabSkeleton /> : data && <Body d={data} />}
    </div>
  )
}

function Body({ d }: { d: AiCosts }) {
  const t = useTranslations('admin.commerce')
  const { count } = useStoreKpiFormats()
  const core = useTranslations('admin.core')
  const c = d.current
  const p = d.previous
  const amt = (row: { price_inr: number }) => row.price_inr
  const label = t('financial.kpi.chargedToWallet')
  const provider = (key: string) =>
    key === 'auto' ? t('financial.txnMethod.unknown') : key === 'platform' ? t('financial.aiCosts.fixedPrice') : aiProviderLabel(key)

  const cols: Col<Grouped>[] = [
    { key: 'feature', label: t('financial.col.feature'), render: r => aiFeatureText(core, r.key) },
    { key: 'calls', label: t('financial.col.calls'), num: true, render: r => count(r.calls) },
    { key: 'amount', label, num: true, render: r => money(amt(r), 2) },
    { key: 'failed', label: t('financial.col.failed'), num: true, render: r => count(r.failed) },
  ]
  const refCols: Col<AiCosts['top_refs'][number]>[] = [
    { key: 'ref', label: t('financial.col.reference'), render: r => <span className="font-mono text-xs">{r.ref}</span> },
    { key: 'feature', label: t('financial.col.feature'), render: r => aiFeatureText(core, r.feature) },
    { key: 'calls', label: t('financial.col.calls'), num: true, render: r => count(r.calls) },
    { key: 'amount', label, num: true, render: r => money(amt(r), 2) },
  ]

  return (
    <div className="space-y-5 max-md:space-y-4">
      <WidgetArea area="financial.ai_costs.kpis">
        <Kpi label={label} value={money(amt(c), 2)} delta={delta(amt(c), amt(p))} invert highlight />
        <Kpi label={t('financial.kpi.calls')} value={count(c.calls)} delta={delta(c.calls, p.calls)} />
        {d.by_capability.slice(0, 3).map(g => (
          <Kpi key={g.key} label={aiCapabilityText(core, g.key)} value={money(amt(g), 2)} sub={t('financial.overview.callCount', { count: count(g.calls) })} />
        ))}
        <Kpi label={t('financial.kpi.failed')} value={count(c.failed)} sub={t('financial.aiCosts.refundedToZero')} />
        <Kpi label={t('financial.kpi.unpaid')} value={count(c.unpaid)} sub={t('financial.aiCosts.shortWallet')} />
      </WidgetArea>

      {c.unpaid > 0 && (
        <Banner ok={false}>
          {t('financial.aiCosts.unpaidBanner', { count: count(c.unpaid) })}
        </Banner>
      )}

      <WidgetArea area="financial.ai_costs.charts" kind="blocks" cols={1}>
      <SplitRow
        at="xl"
        wide={
          // i18n-keys: admin.commerce.financial.chart.granHint.*
          <KeyedTrendCard
            title={t('financial.section.chargedByProvider')}
            hint={t(`financial.chart.granHint.${d.bucket}`)}
            data={d.series}
            keys={d.providers}
            labels={Object.fromEntries(d.providers.map(k => [k, provider(k)]))}
            granularity={d.bucket}
            unit="charge"
          />
        }
        narrow={
          <MixDonutCard
            title={t('financial.section.byCapability')}
            segments={d.by_capability
              .filter(g => amt(g) > 0)
              .map(g => ({ label: aiCapabilityText(core, g.key), value: amt(g), color: CAP_COLOR[g.key] ?? 'rgb(148 163 184)' }))}
            total={money(amt(c))}
            totalLabel={label}
          />
        }
      />
      </WidgetArea>

      <Section title={t('financial.section.byFeature')}>
        <Table rows={d.by_feature} cols={cols} rowKey={r => r.key} empty={t('financial.aiCosts.noUsage')} />
      </Section>

      <Section title={t('financial.section.byProvider')}>
        <Table
          rows={d.by_provider}
          cols={[{ key: 'provider', label: t('financial.col.provider'), render: (r: Grouped) => provider(r.key) }, ...cols.slice(1)]}
          rowKey={r => r.key}
          empty={t('financial.aiCosts.noUsage')}
        />
      </Section>

      {d.top_refs.length > 0 && (
        <Section title={t('financial.aiCosts.topReferences')}>
          <Table rows={d.top_refs} cols={refCols} rowKey={r => r.ref} />
        </Section>
      )}
    </div>
  )
}
