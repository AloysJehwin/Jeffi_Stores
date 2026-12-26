'use client'

import { useLocale, useTranslations } from 'next-intl'
import { CompareArea, DeltaChip } from '@/components/admin/dashboard'
import { DonutSplit, formatBucket } from '@/components/admin/kit/charts'
import type { CrmOverviewData } from '@/lib/crm/overview'
import type { CrmInsights } from '@/lib/shared/crm-insights-shared'
import { BoardCard, SERIES, SplitBar, deltaPct, pctOf, sum, useBoardFormats } from './ui'
import { revenueOf } from './data'

/** Revenue against the previous period, split by first-time and returning buyers. */
export function RevenueCard({ data, className = '' }: { data: CrmOverviewData; className?: string }) {
  const { inr, inrShort } = useBoardFormats()
  const t = useTranslations('admin.customers')
  const tk = useTranslations('admin.kit')
  const locale = useLocale()
  const words = { locale, weekOf: (day: string) => tk('charts.weekOf', { day }) }
  const k = data.current
  const fresh = sum(data.trend.map(r => r.newRevenue))
  const back = sum(data.trend.map(r => r.returningRevenue))
  const points = data.trend.map((r, i) => ({
    label: formatBucket(r.label, data.bucket, false, words),
    detail: formatBucket(r.label, data.bucket, true, words),
    current: revenueOf(r),
    previous: data.trendPrev[i] ? revenueOf(data.trendPrev[i]) : 0,
  }))
  return (
    <BoardCard title={t('crmBoard.growth.revenue')} hint={t('crmBoard.growth.revenueHint')} className={className}>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div>
          <p className="text-[28px] font-semibold leading-9 tracking-tight tabular-nums text-foreground">{inr(k.revenue)}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-foreground-muted">
            <DeltaChip value={deltaPct(k.revenue, data.prior.revenue)} />
            {t('crmBoard.growth.before', { amount: inrShort(data.prior.revenue) })}
          </p>
        </div>
        <div className="w-full max-w-xs space-y-1.5 sm:w-64">
          <SplitBar parts={[{ value: fresh, color: SERIES.newer }, { value: back, color: SERIES.returning }]} />
          <div className="flex justify-between gap-3 text-[11px]">
            <span className="inline-flex items-center gap-1.5 text-foreground-muted">
              <span className="h-2 w-2 rounded-full" style={{ background: SERIES.newer }} />
              {t('crmBoard.hero.firstTime')} <b className="font-semibold tabular-nums text-foreground">{inrShort(fresh)}</b>
            </span>
            <span className="inline-flex items-center gap-1.5 text-foreground-muted">
              <span className="h-2 w-2 rounded-full" style={{ background: SERIES.returning }} />
              {t('crmBoard.hero.returning')} <b className="font-semibold tabular-nums text-foreground">{inrShort(back)}</b>
            </span>
          </div>
        </div>
      </div>
      <CompareArea className="mt-5" points={points} format={inrShort} currentLabel={t('crmBoard.growth.thisPeriod')} previousLabel={t('crmBoard.growth.previous')} />
    </BoardCard>
  )
}

/** Who bought: first-time against returning buyers, and how quickly people come back. */
export function MixCard({ data, insights, windowNote }: { data: CrmOverviewData; insights: CrmInsights | null; windowNote?: string }) {
  const { num } = useBoardFormats()
  const t = useTranslations('admin.customers')
  const k = data.current
  const returning = Math.max(0, k.activeCustomers - k.firstTimeBuyers)
  const fresh = sum(data.trend.map(r => r.newRevenue))
  const back = sum(data.trend.map(r => r.returningRevenue))
  const g = insights?.growth
  const e = insights?.economics
  const days = (n: number | null | undefined) => (n == null ? '-' : t('crmBoard.growth.days', { count: Math.round(n), n: num(Math.round(n)) }))
  const facts = [
    { label: t('crmBoard.growth.repeatRate'), value: pctOf(k.repeatRate) },
    { label: t('crmBoard.growth.toSecond'), value: days(g?.medianDaysToSecond) },
    { label: t('crmBoard.growth.between'), value: days(e?.avgDaysBetween) },
    { label: t('crmBoard.growth.returningShare'), value: fresh + back ? pctOf(back / (fresh + back)) : '-' },
  ]
  return (
    <BoardCard title={t('crmBoard.growth.mix')} hint={t('crmBoard.growth.mixHint')}>
      <DonutSplit
        size={128}
        centerValue={num(k.activeCustomers)}
        centerLabel={t('crmBoard.growth.buyers')}
        segments={[
          { label: t('crmBoard.hero.firstTime'), value: k.firstTimeBuyers, color: SERIES.newer },
          { label: t('crmBoard.hero.returning'), value: returning, color: SERIES.returning },
        ]}
      />
      <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-border-default pt-4">
        {facts.map(f => (
          <div key={f.label} className="min-w-0 max-md:flex max-md:flex-col max-md:justify-between">
            <dt className="truncate max-md:whitespace-normal text-[11px] text-foreground-muted" title={f.label}>{f.label}</dt>
            <dd className="text-base font-semibold tabular-nums text-foreground">{f.value}</dd>
          </div>
        ))}
      </dl>
      {windowNote && <p className="mt-3 text-[11px] text-foreground-muted">{windowNote}</p>}
    </BoardCard>
  )
}
