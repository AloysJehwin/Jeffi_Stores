'use client'

import ShareMenu from '@/components/admin/share/ShareMenu'
import { cloneElement, isValidElement, useState, useCallback, useRef, useMemo } from 'react'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useHasScope } from '@/contexts/AdminScopesContext'
import { ExportButton } from '@/components/admin/export/ExportButton'
import { ap } from '@/lib/shared/admin-path'
import type { DashboardAnalytics, DashboardPeriodCards, AnalyticsRange } from '@/lib/queries'
import { CurrentPageIcon } from '@/components/admin/kit/page-icon'
import { DonutSplit, RankedBars, FunnelBar, LinkedLegend, MiniStat, ListRows, GroupLabel, StatusBadge, ORDER_STATUS, pctStr, hoursStr, delta, formatBucket } from '@/components/admin/kit'
import { DashCard, SegmentedPills, DeltaChip, Sparkline, CompareArea, FlowStream, WeekdayBars, DotCalendar, MetricList, ActivityDrawer } from '@/components/admin/dashboard'
import type { ActivityChannel, DashboardActivity } from '@/lib/dashboard/activity-types'
import OpsInsights from './OpsInsights'
import ProductInsights from './ProductInsights'
import GrowthInsights from './GrowthInsights'
import { SectionLink } from './SectionLink'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { LabelRow, figureFit, figureStep, sizeOf, useOwnCard } from '@/components/admin/kit/own-card'
import { TIME_ZONE, zonedToday } from '@jeffi/i18n'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useDashMoney } from './dash-money'
import { presetRange, type Period } from '@/lib/overview/period'


// Live counts (all-time open orders); the period-bound lists come from `DashboardPeriodCards`.
interface DashboardMetrics {
  funnel: { pending: number; processing: number }
}

/** Everything a range change refetches in one response. */
interface RangeBundle {
  analytics: DashboardAnalytics
  period: DashboardPeriodCards
  activity: DashboardActivity | null
  weekActivity: DashboardActivity | null
}

const WEEK_CHANNELS = ['all', 'online', 'cod', 'business']

const RANGE_NAMES: Record<AnalyticsRange, string> = { today: 'today', '7d': 'week', '30d': 'month', '90d': 'quarter', month: 'thisMonth', year: 'year' }

/** The range's store days as the server windows them (dashboardWindow): a year starts on the first of the month 11 months back. */
function rangePeriod(range: AnalyticsRange, today: string): Period {
  if (range !== 'year') return presetRange(range, today)
  const [y, m] = today.split('-').map(Number)
  return { from: new Date(Date.UTC(y, m - 12, 1)).toISOString().slice(0, 10), to: today }
}

async function fetchActivity(query: string): Promise<DashboardActivity | null> {
  try {
    const res = await fetch(`/api/admin/dashboard/activity?${query}`, { credentials: 'include' })
    if (!res.ok) return null
    const j = await res.json()
    return j.activity ?? null
  } catch {
    return null
  }
}

// Snapshot cards show the state right now, whatever period is picked.
function NowTag() {
  const t = useTranslations('admin.core')
  return <span className="ms-1.5 rounded-full border border-border-default px-1.5 py-px align-middle text-[10px] font-normal text-foreground-muted">{t('dashboard.now')}</span>
}

// A tile's sum in the look's size (S, M, L), on phones then from sm up; a long sum a step or two smaller.
const KPI_SIZES = [
  [['[--kpi:18px]', '[--kpi:22px]', '[--kpi:28px]'], ['sm:[--kpi:22px]', 'sm:[--kpi:28px]', 'sm:[--kpi:32px]']],
  [['[--kpi:16px]', '[--kpi:18px]', '[--kpi:22px]'], ['sm:[--kpi:18px]', 'sm:[--kpi:22px]', 'sm:[--kpi:28px]']],
  [['[--kpi:14px]', '[--kpi:16px]', '[--kpi:18px]'], ['sm:[--kpi:16px]', 'sm:[--kpi:18px]', 'sm:[--kpi:22px]']],
] as const

function KpiCard({ label, value, pct, spark, vsLabel, href }: { label: string; value: string; pct?: number | null; spark?: number[]; vsLabel: string; href?: string }) {
  const t = useTranslations('admin.core')
  // The DashCard takes the slot; the rest of the look is drawn here.
  const { look, valueStyle, note, icon } = useOwnCard()
  href = look?.href ?? href
  const delta = pct !== undefined && !look?.hideDelta
  const vs = !look?.hideDelta && !look?.hideSub
  // The sum never breaks and never outgrows the tile (its type gives way to the tile's width); the curve beside it
  // shrinks, then goes under it.
  const [phone, wide] = KPI_SIZES[figureStep(value)]
  const body = (
    <div className="flex flex-wrap items-end justify-between gap-x-2 gap-y-1 [container-type:inline-size]">
      <div>
        <LabelRow icon={icon}>
          <p className="text-xs font-medium text-foreground-muted">
            {label}
            {note}
          </p>
        </LabelRow>
        <p
          data-kpi-value=""
          className={`mt-1 whitespace-nowrap ${sizeOf(look, phone)} ${sizeOf(look, wide)} font-semibold leading-8 tracking-tight tabular-nums text-foreground`}
          style={{ ...figureFit(value), ...valueStyle }}
        >
          {value}
        </p>
        {(delta || vs) && (
          <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-foreground-muted">
            {delta && <DeltaChip value={pct} />}
            {vs && <span>{vsLabel}</span>}
          </p>
        )}
        {look?.after}
      </div>
      {spark && spark.length > 1 && (
        <div data-kpi-curve="" className="ms-auto hidden min-w-[3.5rem] max-w-[6rem] flex-[1_1_6rem] sm:block">
          <Sparkline values={spark} width={96} height={32} ariaLabel={t('dashboard.trend', { label })} className="block h-8 w-full" />
        </div>
      )}
    </div>
  )
  return href ? (
    <Link href={href} aria-label={label} className="block rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500">
      <DashCard className="h-full transition-transform duration-200 hover:-translate-y-0.5">{body}</DashCard>
    </Link>
  ) : (
    <DashCard>{body}</DashCard>
  )
}

function QuietStat({ label, value, sub, href }: { label: string; value: string; sub?: string; href?: string }) {
  const { look, attrs, valueStyle, note, titleIcon } = useOwnCard()
  href = look?.href ?? href
  if (look?.hideSub) sub = undefined
  const inner = (
    <>
      <span className="text-foreground-muted">
        {titleIcon}
        {label}
        {note}
      </span>{' '}
      <span className={`font-semibold tabular-nums text-foreground${sizeOf(look, [' text-[11px]', '', ' text-sm'])}`} style={valueStyle}>
        {value}
      </span>
      {sub && <span className="text-foreground-muted"> · {sub}</span>}
      {look?.after}
    </>
  )
  return href ? (
    <Link {...attrs} href={href} className="text-xs hover:underline max-md:inline-block max-md:py-3.5">
      {inner}
    </Link>
  ) : (
    <span {...attrs} className="text-xs">
      {inner}
    </span>
  )
}

/**
 * Interactive analytics section of the admin dashboard. `ops` renders under the header
 * (support alert + quick actions); `footer` renders last (my tasks + needs attention).
 * Range switches refetch /api/admin/dashboard/analytics; both slots stay static.
 */
export default function AnalyticsDashboardClient({
  initial,
  initialPeriod,
  metrics,
  host,
  username,
  ops,
  footer,
  activity: initialActivity = null,
  periodActivity: initialPeriodActivity = null,
  storeName,
}: {
  /** Long history (26 weeks) for the shipped drawer. */
  activity?: DashboardActivity | null
  /** Shipped/weekday activity windowed to the initial range. */
  periodActivity?: DashboardActivity | null
  initialPeriod: DashboardPeriodCards
  storeName?: string
  initial: DashboardAnalytics
  metrics: DashboardMetrics
  host: string
  username: string
  ops?: ReactNode
  footer?: ReactNode
}) {
  const t = useTranslations('admin.core')
  const locale = useLocale()
  const { rs, rsCompact, numStr } = useDashMoney()
  const india = useStoreIsIndia()
  // The store's day, as the activity queries count it, so the server render and the browser agree.
  const storeTz = useStoreConfig().region?.timeZone || TIME_ZONE
  const canFinancial = useHasScope('financial:read')
  const canInventory = useHasScope('inventory:read')
  const canReturns = useHasScope('returns:read')
  const canTraffic = useHasScope('traffic:read')
  const [data, setData] = useState<DashboardAnalytics>(initial)
  const [range, setRange] = useState<AnalyticsRange>(initial.range)
  const [loading, setLoading] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [weekChannel, setWeekChannel] = useState<ActivityChannel>('all')
  const [period, setPeriod] = useState<DashboardPeriodCards>(initialPeriod)
  const [calData, setCalData] = useState<DashboardActivity | null>(initialPeriodActivity)
  const [weekData, setWeekData] = useState<DashboardActivity | null>(initialPeriodActivity)
  const rangeSeq = useRef(0)
  const weekSeq = useRef(0)
  const shippedCard = useRef<HTMLDivElement>(null)
  const today = useMemo(() => zonedToday(storeTz), [storeTz])
  // What changed cards follow: the picked range, before its data arrives.
  const pagePeriod = useMemo(() => rangePeriod(range, today), [range, today])

  const loadDrawer = useCallback(({ weeks, channel }: { weeks: number; channel: ActivityChannel }) => fetchActivity(`weeks=${weeks}&channel=${channel}`), [])

  const changeWeekChannel = useCallback(
    async (c: ActivityChannel) => {
      setWeekChannel(c)
      const seq = ++weekSeq.current
      const next = await fetchActivity(`range=${range}&channel=${c}`)
      if (next && seq === weekSeq.current) setWeekData(next)
    },
    [range]
  )

  const closeDrawer = useCallback(() => {
    setDrawerOpen(false)
    requestAnimationFrame(() => shippedCard.current?.querySelector<HTMLElement>('[role="button"]')?.focus())
  }, [])

  // Every card for a range arrives in one response; a reply for an older pick is dropped.
  const changeRange = useCallback(
    async (r: AnalyticsRange) => {
      if (r === range) return
      const seq = ++rangeSeq.current
      weekSeq.current++
      setRange(r)
      setLoading(true)
      try {
        const res = await fetch(`/api/admin/dashboard/analytics?range=${r}&channel=${weekChannel}`, { credentials: 'include' })
        if (res.ok && seq === rangeSeq.current) {
          const j = (await res.json()) as Partial<RangeBundle>
          if (j.analytics) setData(j.analytics)
          if (j.period) setPeriod(j.period)
          setCalData(j.activity ?? null)
          setWeekData(j.weekActivity ?? j.activity ?? null)
        }
      } catch {
        /* keep previous data */
      } finally {
        if (seq === rangeSeq.current) setLoading(false)
      }
    },
    [range, weekChannel]
  )

  const k = data.kpis
  const { money, conversion } = data.insights
  const totalPay = data.payment.online + data.payment.cod + data.payment.other
  const activeBuyers = data.customerSplit.newCustomers + data.customerSplit.returningCustomers
  const repeatRate = activeBuyers > 0 ? (data.customerSplit.returningCustomers / activeBuyers) * 100 : null

  const vsLabel = data.range === 'today' ? t('dashboard.vs.yesterday') : t('dashboard.vs.period')
  const rangeOptions: { value: AnalyticsRange; label: string }[] = [
    { value: 'today', label: t('dashboard.ranges.today') },
    { value: '7d', label: t('dashboard.ranges.days', { count: 7 }) },
    { value: '30d', label: t('dashboard.ranges.days', { count: 30 }) },
    { value: '90d', label: t('dashboard.ranges.days', { count: 90 }) },
    { value: 'month', label: t('dashboard.ranges.month') },
    { value: 'year', label: t('dashboard.ranges.year') },
  ]
  // i18n-keys: admin.core.dashboard.rangeNames.*
  const rangeName = RANGE_NAMES[data.range] ? t(`dashboard.rangeNames.${RANGE_NAMES[data.range]}`) : data.rangeLabel
  // i18n-keys: admin.core.dashboard.channels.*
  const weekChannels = WEEK_CHANNELS.filter(value => india || value !== 'cod').map(value => ({ value, label: t(`dashboard.channels.${value}`) }))
  const bucketWords = { locale, weekOf: (day: string) => t('dashboard.weekOf', { day }) }
  // Phones: the header is a grid (title, share, export / the chips below); md up it is the row it always was.
  const rangeBar = (
    <div className="contents md:flex md:max-w-full md:items-center md:gap-2">
      <div className="col-span-3 row-start-2 min-w-0 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <SegmentedPills ariaLabel={t('dashboard.dateRange')} options={rangeOptions} value={range} onChange={changeRange} />
      </div>
      <div className="col-start-3 row-start-1 max-md:self-end md:contents">
        <ExportButton exportKey="dashboard.analytics" query={`range=${data.range}`} />
      </div>
    </div>
  )
  const f = data.insights.fulfilment
  const covered = money.costCoveragePct != null && money.costCoveragePct < 100 ? t('dashboard.quiet.costCoverage', { percent: money.costCoveragePct }) : null
  const wd = weekData
  const cal = calData

  return (
    <div className="space-y-6 max-md:space-y-4">
      <header className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-start gap-x-1.5 gap-y-3 md:flex md:flex-wrap md:items-end md:justify-between md:gap-3">
        <div className="col-start-1 row-start-1 flex min-w-0 items-center gap-3 max-md:me-1.5">
          <CurrentPageIcon />
          {/* Phones: 4px under the title, as in the kit header, so Share and Export (bottom-aligned) centre on its line. */}
          <div className="min-w-0 max-md:pb-1">
            <p className="text-xs text-foreground-muted">{t('dashboard.welcome', { name: username })}</p>
            <h1 className="mt-0.5 break-words text-[28px] font-semibold leading-9 tracking-[-0.02em] text-foreground max-md:text-xl max-md:leading-7">{t('dashboard.title')}</h1>
            <p className="mt-1 text-sm text-foreground-muted max-md:hidden">{t('dashboard.subtitle', { range: rangeName.toLowerCase() })}</p>
          </div>
        </div>
        <div className="contents md:flex md:flex-wrap md:items-center md:gap-2">
          <div className="col-start-2 row-start-1 max-md:self-end md:contents">
            <ShareMenu title={t('dashboard.title')} />
          </div>
          {rangeBar}
        </div>
      </header>

      {ops}

      <div className={`space-y-6 max-md:space-y-4 transition-opacity ${loading ? 'opacity-60' : ''}`}>
        <div className="space-y-3">
          <WidgetArea area="dashboard.kpis" period={pagePeriod} tour="dashboard.kpis" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <KpiCard label={t('dashboard.kpi.orders')} value={numStr(k.orders)} pct={k.ordersPct} spark={data.spark.orders} vsLabel={vsLabel} href={ap('/admin/orders', host)} />
            <KpiCard label={t('dashboard.kpi.aov')} value={rs(k.aov)} pct={k.aovPct} spark={data.spark.aov} vsLabel={vsLabel} href={canFinancial ? ap('/admin/financial', host) : undefined} />
            <KpiCard label={t('dashboard.kpi.customers')} value={numStr(k.customers)} pct={k.customersPct} spark={data.spark.customers} vsLabel={vsLabel} href={ap('/admin/customers', host)} />
            <KpiCard label={t('dashboard.kpi.conversion')} value={pctStr(conversion.rate, 2)} pct={conversion.ratePct} spark={data.spark.conversion} vsLabel={vsLabel} href={canTraffic ? ap('/admin/traffic', host) : undefined} />
          </WidgetArea>
          <WidgetArea area="dashboard.quiet.kpis" period={pagePeriod} className="flex flex-wrap items-center gap-x-6 gap-y-1.5 max-md:gap-y-0 px-1">
            {canFinancial ? (
              <QuietStat
                label={t('dashboard.quiet.grossMargin')}
                value={money.marginPct == null && covered ? pctStr(null) : rsCompact(money.gross)}
                sub={[money.marginPct != null && t('dashboard.quiet.costedLines', { percent: pctStr(money.marginPct) }), covered].filter(Boolean).join(' · ') || t('dashboard.quiet.noRevenue')}
                href={ap('/admin/financial', host)}
              />
            ) : (
              <QuietStat label={t('dashboard.quiet.paidOrders')} value={numStr(conversion.paidOrders)} sub={t('dashboard.quiet.prev', { value: numStr(conversion.paidOrdersPrev) })} href={ap('/admin/orders', host)} />
            )}
            <QuietStat label={t('dashboard.quiet.unitsSold')} value={numStr(Math.round(money.units))} sub={t('dashboard.quiet.prev', { value: numStr(Math.round(money.unitsPrev)) })} href={ap('/admin/products', host)} />
            <QuietStat label={t('dashboard.quiet.repeatRate')} value={pctStr(repeatRate, 0)} sub={t('dashboard.quiet.returning', { returning: numStr(data.customerSplit.returningCustomers), buyers: numStr(activeBuyers) })} href={ap('/admin/customers', host)} />
          </WidgetArea>
        </div>

        <section data-tour="dashboard.revenue" className="space-y-3">
          <h2 className="text-sm font-semibold text-foreground">
            {t('dashboard.revenue.title')} <span className="text-[11px] font-normal text-foreground-muted">{data.range === 'today' ? t('dashboard.revenue.comparedYesterday') : t('dashboard.revenue.comparedPeriod')}</span>
          </h2>
          <WidgetArea area="dashboard.revenue" period={pagePeriod} kind="blocks" cols={3} className="grid grid-cols-1 gap-3 max-md:gap-4 xl:grid-cols-3">
            <DashCard className="xl:col-span-2" title={t('dashboard.revenue.title')} action={<SectionLink href={canFinancial ? ap('/admin/financial', host) : undefined} label={t('dashboard.links.ledger')} />}>
              <p className="text-[32px] font-semibold leading-10 tracking-tight tabular-nums text-foreground sm:text-[40px] sm:leading-[48px]">{rs(k.revenue)}</p>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-foreground-muted">
                <DeltaChip value={k.revenuePct} />
                <span>{t('dashboard.vs.amount', { amount: rs(k.revenuePrev) })}</span>
              </p>
              <div className="mt-3">
                <CompareArea
                  points={data.trend.map((point, i) => ({ label: formatBucket(point.label, data.trendBucket, false, bucketWords), detail: formatBucket(point.label, data.trendBucket, true, bucketWords), current: point.revenue, previous: data.trendPrev[i]?.revenue ?? 0 }))}
                  format={rs}
                />
              </div>
            </DashCard>
            <DashCard title={t('dashboard.flow.title')} hint={t('dashboard.flow.hint')} action={<SectionLink href={ap('/admin/orders', host)} label={t('dashboard.links.allOrders')} />}>
              <FlowStream flow={data.flow} />
            </DashCard>
          </WidgetArea>
        </section>

        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-foreground">
            {t('dashboard.fulfilment.title')} <span className="text-[11px] font-normal text-foreground-muted">{t('dashboard.fulfilment.openOrders', { count: numStr(metrics.funnel.pending + metrics.funnel.processing) })}</span>
            <NowTag />
          </h2>
          <WidgetArea area="dashboard.fulfilment" period={pagePeriod} kind="blocks" cols={3} className="grid grid-cols-1 gap-3 max-md:gap-4 lg:grid-cols-3">
            <DashCard title={t('dashboard.fulfilment.week')} hint={t('dashboard.fulfilment.weekHint')}>
              {wd ? (
                <WeekdayBars
                  days={wd.thisWeek}
                  avg={wd.placedAvg8w}
                  today={today}
                  channels={weekChannels}
                  channel={weekChannel}
                  onChannelChange={v => changeWeekChannel(v as ActivityChannel)}
                />
              ) : (
                <p className="py-8 text-center text-xs text-foreground-muted">{t('dashboard.fulfilment.weekUnavailable')}</p>
              )}
            </DashCard>
            <div ref={shippedCard} className="min-w-0">
              <DashCard
                title={t('dashboard.fulfilment.shipped')}
                hint={cal ? t('dashboard.fulfilment.shippedHint') : undefined}
                onClick={initialActivity ? () => setDrawerOpen(true) : undefined}
                ariaLabel={t('dashboard.fulfilment.shippedOpen')}
                className="h-full"
              >
                {cal ? (
                  <>
                    <p className="text-[28px] font-semibold leading-9 tabular-nums text-foreground">{numStr(cal.totals.shipped)}</p>
                    <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-foreground-muted">
                      <span>{t('dashboard.fulfilment.busiestDay', { value: cal.totals.busiestDay ? numStr(cal.totals.busiestDay.count) : '–' })}</span>
                      <span>{t('dashboard.fulfilment.streak', { days: cal.totals.currentStreak })}</span>
                    </div>
                    <DotCalendar days={cal.days} className="mt-3" />
                  </>
                ) : (
                  <p className="py-8 text-center text-xs text-foreground-muted">{t('dashboard.fulfilment.shippedUnavailable')}</p>
                )}
              </DashCard>
            </div>
            <DashCard title={t('dashboard.fulfilment.health')} action={<SectionLink href={ap('/admin/orders?status=processing', host)} label={t('dashboard.links.processing')} />}>
              <MetricList
                metrics={[
                  { label: t('dashboard.fulfilment.timeToShip'), value: hoursStr(f.avgHoursToShip), delta: delta(f.avgHoursToShip, f.avgHoursToShipPrev), invertDelta: true },
                  { label: t('dashboard.fulfilment.onTime'), value: pctStr(f.onTimePct, 0) },
                  // Only the Indian courier integration reports a parcel's way back.
                  ...(india ? [{ label: t('dashboard.fulfilment.rtoOrders'), value: numStr(data.returns.rtoInTransit + data.returns.rtoDelivered), hint: t('dashboard.fulfilment.inTransit', { count: numStr(data.returns.rtoInTransit) }) }] : []),
                  { label: t('dashboard.fulfilment.returnRate'), value: pctStr(f.returnRate) },
                ]}
              />
            </DashCard>
          </WidgetArea>
        </section>

        <WidgetArea area="dashboard.funnel" period={pagePeriod} kind="blocks" cols={3} className="grid grid-cols-1 gap-3 max-md:gap-4 xl:grid-cols-3">
          <div className="xl:col-span-2 [&>section]:h-full">
          <DashCard title={t('dashboard.funnel')} action={<SectionLink href={ap('/admin/orders', host)} label={t('dashboard.links.allOrders')} />}>
          <FunnelBar
            counts={{
              pending: period.funnel.pending,
              processing: period.funnel.processing,
              shipped: period.funnel.shipped,
              out_for_delivery: period.funnel.outForDelivery,
              delivered: period.funnel.delivered,
              cancelled: period.funnel.cancelled,
            }}
            hrefFor={key => ap(`/admin/orders?status=${key}`, host)}
          />
        </DashCard>
          </div>
          <DashCard title={t('dashboard.payment.title')} action={<SectionLink href={canFinancial ? ap('/admin/financial', host) : undefined} label={t('dashboard.links.ledger')} />}>
            <DonutSplit
              size={130}
              centerValue={rs(totalPay)}
              centerLabel={t('dashboard.payment.collected')}
              segments={[
                { label: t('dashboard.payment.online'), value: data.payment.online, color: 'rgb(59 130 246)' },
                // Cash on delivery is for stores in India.
                ...(india ? [{ label: t('dashboard.payment.cod'), value: data.payment.cod, color: 'rgb(245 158 11)' }] : []),
                ...(data.payment.other > 0 ? [{ label: t('dashboard.payment.other'), value: data.payment.other, color: 'rgb(148 163 184)' }] : []),
              ]}
            />
            <LinkedLegend
              items={[
                { label: t('dashboard.payment.online'), value: rs(data.payment.online), color: 'rgb(59 130 246)', href: ap('/admin/orders', host) },
                ...(india ? [{ label: t('dashboard.payment.cod'), value: rs(data.payment.cod), color: 'rgb(245 158 11)', href: ap('/admin/orders', host) }] : []),
              ]}
            />
            {data.payment.codOutstanding > 0 && (
              <div className="mt-3 pt-3 border-t border-border-default">
                <MiniStat
                  label={t('dashboard.payment.codOutstanding', { count: data.payment.codOutstandingCount })}
                  value={rs(data.payment.codOutstanding)}
                  tone="text-amber-600 dark:text-amber-400"
                  href={canFinancial ? ap('/admin/financial', host) : undefined}
                />
              </div>
            )}
          </DashCard>
        </WidgetArea>

        <GroupLabel title={t('dashboard.groups.service.title')} hint={t('dashboard.groups.service.hint')} />
        <OpsInsights data={data} host={host} />

        <WidgetArea area="dashboard.top" period={pagePeriod} kind="blocks" cols={3} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          <DashCard title={t('dashboard.top.categories')} action={<SectionLink href={ap('/admin/categories', host)} label={t('dashboard.links.categories')} />}>
            <RankedBars items={data.topCategories.map(c => ({ name: c.name, value: c.revenue, sub: rs(c.revenue) }))} />
          </DashCard>
          <DashCard title={t('dashboard.top.brands')} action={<SectionLink href={ap('/admin/brands', host)} label={t('dashboard.links.brands')} />}>
            <RankedBars items={data.topBrands.map(b => ({ name: b.name, value: b.revenue, sub: rs(b.revenue) }))} barClass="bg-violet-500" />
          </DashCard>
          <DashCard title={t('dashboard.buyerMix.title')} action={<SectionLink href={ap('/admin/business/customers', host)} label={t('dashboard.links.business')} />}>
            <DonutSplit
              size={130}
              centerValue={rs(data.buyerSplit.businessRevenue + data.buyerSplit.consumerRevenue)}
              centerLabel={t('dashboard.buyerMix.revenue')}
              segments={[
                { label: t('dashboard.buyerMix.business', { count: data.buyerSplit.business }), value: data.buyerSplit.businessRevenue, color: '#7cb900' },
                { label: t('dashboard.buyerMix.consumer', { count: data.buyerSplit.consumer }), value: data.buyerSplit.consumerRevenue, color: 'rgb(59 130 246)' },
              ]}
            />
          </DashCard>
        </WidgetArea>

        <GroupLabel title={t('dashboard.groups.product.title')} hint={t('dashboard.groups.product.hint')} />
        <ProductInsights data={data} host={host} period={pagePeriod} />

        <WidgetArea area="dashboard.lists" period={pagePeriod} kind="blocks" cols={2} className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <DashCard title={t('dashboard.top.products')} action={<SectionLink href={ap('/admin/products', host)} label={t('dashboard.links.allProducts')} />}>
            <ListRows
              rows={period.topProducts.map((p, i) => ({
                key: p.id,
                primary: `${i + 1}. ${p.name}`,
                value: t('dashboard.top.sold', { qty: p.qty, amount: rs(p.revenue) }),
                href: ap(`/admin/products/${p.id}/edit`, host),
              }))}
            />
          </DashCard>
          <DashCard title={t('dashboard.top.recentOrders')} action={<SectionLink href={ap('/admin/orders', host)} label={t('dashboard.links.allOrders')} />}>
            <ListRows
              rows={period.recentOrders.map((o: any) => ({
                key: o.id,
                primary: `#${o.order_number || o.id.slice(0, 8)}`,
                secondary: o.users?.first_name ? `${o.users.first_name} ${o.users.last_name || ''}`.trim() : o.customer_name || t('dashboard.top.guest'),
                value: rs(Number(o.total_amount)),
                badge: <StatusBadge status={o.status} map={ORDER_STATUS} />,
                href: ap(`/admin/orders/${o.id}/view`, host),
              }))}
            />
          </DashCard>
        </WidgetArea>

        <GroupLabel title={t('dashboard.groups.growth.title')} hint={t('dashboard.groups.growth.hint')} />
        <GrowthInsights data={data} host={host} period={pagePeriod} />

        <WidgetArea area="dashboard.stock" period={pagePeriod} kind="blocks" cols={3} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {canInventory && (
            <DashCard title={<>{t('dashboard.stock.title')}<NowTag /></>} action={<SectionLink href={ap('/admin/inventory', host)} label={t('dashboard.links.inventory')} />}>
              <div className="space-y-0.5">
                <MiniStat label={t('dashboard.stock.inStock')} value={String(data.inventory.inStock)} tone="text-green-600 dark:text-green-400" href={ap('/admin/inventory', host)} />
                <MiniStat label={t('dashboard.stock.lowStock')} value={String(data.inventory.lowStock)} tone="text-amber-600 dark:text-amber-400" href={ap('/admin/inventory', host)} />
                <MiniStat label={t('dashboard.stock.outOfStock')} value={String(data.inventory.outOfStock)} tone="text-red-500" href={ap('/admin/inventory', host)} />
                <MiniStat label={t('dashboard.stock.value')} value={rs(data.inventory.stockValue)} href={canFinancial ? ap('/admin/financial', host) : undefined} />
              </div>
            </DashCard>
          )}
          <DashCard title={t('dashboard.customerSplit.title')} action={<SectionLink href={ap('/admin/customers', host)} label={t('dashboard.links.customers')} />}>
            <DonutSplit
              size={130}
              centerValue={numStr(activeBuyers)}
              centerLabel={t('dashboard.customerSplit.active')}
              segments={[
                { label: t('dashboard.customerSplit.new'), value: data.customerSplit.newCustomers, color: 'rgb(16 185 129)' },
                { label: t('dashboard.customerSplit.returning'), value: data.customerSplit.returningCustomers, color: 'rgb(59 130 246)' },
              ]}
            />
          </DashCard>
          {canReturns && (
            <DashCard title={india ? t('dashboard.returns.title') : t('dashboard.links.returns')} action={<SectionLink href={ap('/admin/returns', host)} label={t('dashboard.links.returns')} />}>
              <div className="space-y-0.5">
                <MiniStat label={t('dashboard.returns.requests')} value={String(data.returns.total)} href={ap('/admin/returns', host)} />
                {india && <MiniStat label={t('dashboard.returns.inTransit')} value={String(data.returns.rtoInTransit)} tone="text-amber-600 dark:text-amber-400" href={ap('/admin/returns', host)} />}
                {india && <MiniStat label={t('dashboard.returns.deliveredBack')} value={String(data.returns.rtoDelivered)} tone="text-red-500" href={ap('/admin/returns', host)} />}
              </div>
            </DashCard>
          )}
        </WidgetArea>
      </div>

      {/* The page's dashboard.attention area: its changed cards follow the range too. */}
      {isValidElement<{ area?: string; period?: Period | null }>(footer) && footer.props.area ? cloneElement(footer, { period: pagePeriod }) : footer}

      {initialActivity && <ActivityDrawer activity={initialActivity} open={drawerOpen} onClose={closeDrawer} storeName={storeName} today={today} load={loadDrawer} />}
    </div>
  )
}
