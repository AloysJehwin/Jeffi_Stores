'use client'

import { PageInsights } from '@/components/admin/insights'
import { useReviewsInsights } from './reviews-insights'
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ProductLink } from '@/components/admin/product-preview/ProductPreview'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { AlertTriangle, Star } from 'lucide-react'
import { Kpi, Section, Badge, Banner, Empty, api, pct, change } from '@/components/admin/channels/ui'
import { TrendChart, type ChartPoint, type SeriesDef } from '@/components/admin/dashboard/Charts'
import { ap } from '@/lib/shared/admin-path'
import { PeriodBar } from '@/components/admin/kit/period'
import { ListFilters, useFilterQuery } from '@/components/admin/kit/list-filters'
import { REVIEW_ALIASES, REVIEW_FIELDS, REVIEW_SEARCH } from '@/lib/filters/fields/reviews'
import { istToday, parsePeriod, runningAverage, type Period } from '@/lib/reviews/overview-period'
import ReviewsOverviewSkeleton from './ReviewsOverviewSkeleton'
import { SplitRow } from '@/components/admin/kit'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'
import { useStoreConfig } from '@/contexts/StoreConfigContext'

interface Stats {
  reviews: number
  avgRating: number | null
  positive: number
  negative: number
  withPhotos: number
  verified: number
  approved: number
}
interface ProductRow {
  id: string
  name: string
  slug: string | null
  reviews: number
  avgRating: number | null
  newReviews: number
  negative?: number
}
interface Funnel {
  messages: number
  emails: number
  otherChannels: number
  orders: number
  opened: number
  clicked: number
  reviewed: number
}
interface FormsStats {
  submissions: number
  coupons: number
  pending: number
}
export interface ReviewsOverviewData {
  period: Period
  previous: Period
  kpis: { current: Stats; previous: Stats }
  pending: { count: number; negative: number; oldest: string | null }
  allTime: { reviews: number; avgRating: number | null }
  distribution: { rating: number; count: number }[]
  trend: { day: string; reviews: number; negative: number; avgRating: number | null }[]
  products: {
    minReviews: number
    top: ProductRow[]
    lowest: ProductRow[]
    mostNegative: ProductRow[]
    ratingDrops: {
      id: string
      name: string
      slug: string | null
      beforeAvg: number | null
      afterAvg: number | null
      newAvg: number | null
      newReviews: number
    }[]
  }
  recentNegative: {
    id: string
    rating: number
    title: string | null
    comment: string
    createdAt: string
    isApproved: boolean
    verified: boolean
    productId: string | null
    productName: string | null
    customer: string | null
  }[]
  funnel: { current: Funnel; previous: Funnel }
  forms: {
    current: FormsStats
    previous: FormsStats
    pendingByForm: { id: string; title: string; pending: number }[]
  } | null
}

const ratio = (a: number, b: number) => (b ? a / b : null)
const rating = (v: number | null | undefined) => (v == null ? '-' : v.toFixed(2))
const ratingDelta = (cur: number | null, prev: number | null) => (cur != null && prev ? (cur - prev) / prev : null)
const ageDays = (iso: string | null) => (iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000) : 0)
const listHref = (filter: string, q?: string) =>
  ap(`/admin/reviews?tab=list&filter=${filter}${q ? `&q=${encodeURIComponent(q)}` : ''}`)

// The overview follows the list's filters except its Pending / Approved switch (its KPIs split by it).
const OVERVIEW_FIELDS = REVIEW_FIELDS.filter(f => f.key !== 'approval')

type Translate = ReturnType<typeof useTranslations>

const trendSeries = (t: Translate): SeriesDef[] => [
  { key: 'reviews', label: t('reviews.title'), color: 'rgb(224 123 63)', kind: 'bar', axis: 'count', on: true },
  { key: 'negative', label: t('reviews.overview.kpi.negative'), color: 'rgb(239 68 68)', kind: 'line', axis: 'count', on: true },
]
const ratingSeries = (t: Translate): SeriesDef[] => [
  { key: 'avg', label: t('reviews.overview.series.running'), color: 'rgb(234 179 8)', kind: 'line', axis: 'count', on: true },
  { key: 'daily', label: t('reviews.overview.series.daily'), color: 'rgb(59 130 246)', kind: 'line', axis: 'count', on: false },
]
const BAR_TONE: Record<number, string> = {
  5: 'bg-green-500',
  4: 'bg-green-400',
  3: 'bg-amber-400',
  2: 'bg-orange-500',
  1: 'bg-red-500',
}

function Distribution({ rows, total }: { rows: { rating: number; count: number }[]; total: number }) {
  const { count } = useStoreKpiFormats()
  return (
    <div className="space-y-2.5">
      {[...rows].reverse().map(r => {
        const share = total ? r.count / total : 0
        return (
          <div key={r.rating} className="flex items-center gap-3 text-xs">
            <span className="w-8 shrink-0 flex items-center gap-0.5 text-foreground-secondary tabular-nums">
              {r.rating}
              <Star className="w-3 h-3 text-amber-400 fill-amber-400" />
            </span>
            <div className="flex-1 h-2.5 bg-surface-secondary rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full ${BAR_TONE[r.rating]}`}
                style={{ width: `${share ? Math.max(2, share * 100) : 0}%` }}
              />
            </div>
            <span className="w-20 text-end shrink-0 tabular-nums text-foreground">
              {count(r.count)} <span className="text-foreground-muted">({pct(share, 0)})</span>
            </span>
          </div>
        )
      })}
    </div>
  )
}

function ProductList({
  rows,
  empty,
  metric,
}: {
  rows: ProductRow[]
  empty: string
  metric: (r: ProductRow) => React.ReactNode
}) {
  if (!rows.length) return <Empty msg={empty} />
  return (
    <ul className="divide-y divide-border-default/60">
      {rows.map(r => (
        <li key={r.id} className="flex items-center justify-between gap-3 py-2 text-sm">
          <ProductLink productId={r.id} title={r.name} className="min-w-0 truncate text-foreground hover:text-accent-500">
            {r.name}
          </ProductLink>
          <span className="shrink-0 text-xs text-foreground-secondary tabular-nums">{metric(r)}</span>
        </li>
      ))}
    </ul>
  )
}

function FunnelStep({ label, value, base, sub }: { label: string; value: number; base: number; sub?: string }) {
  const t = useTranslations('admin.commerce')
  const { count } = useStoreKpiFormats()
  const share = ratio(value, base)
  return (
    <div className="flex-1 min-w-[8rem] rounded-lg border border-border-default bg-surface p-3">
      <p className="text-xs text-foreground-muted">{label}</p>
      <p className="text-lg font-bold tabular-nums text-foreground">{count(value)}</p>
      <div className="mt-1.5 h-1.5 bg-surface-secondary rounded-full overflow-hidden">
        <div className="h-full bg-accent-500 rounded-full" style={{ width: `${Math.min(100, (share ?? 0) * 100)}%` }} />
      </div>
      <p className="mt-1 text-[11px] text-foreground-muted">{sub ?? (base ? t('reviews.overview.ofAsked', { share: pct(share) }) : '-')}</p>
    </div>
  )
}

interface Attention {
  key: string
  tone: 'red' | 'amber' | 'blue'
  title: string
  detail?: string
  href: string
  action: string
}

function buildAttention(d: ReviewsOverviewData, t: Translate, count: (n: number) => string): Attention[] {
  const items: Attention[] = []
  if (d.pending.count) {
    const age = ageDays(d.pending.oldest)
    items.push({
      key: 'pending',
      tone: age > 3 ? 'red' : 'amber',
      title: t('reviews.overview.attention.pendingTitle', { count: d.pending.count, shown: count(d.pending.count) }),
      detail: d.pending.negative
        ? t('reviews.overview.attention.oldestNegative', { negative: count(d.pending.negative), count: age })
        : t('reviews.overview.attention.oldest', { count: age }),
      href: listHref('pending'),
      action: t('reviews.overview.attention.moderate'),
    })
  }
  for (const r of d.recentNegative) {
    items.push({
      key: `neg-${r.id}`,
      tone: 'red',
      title: r.productName != null
        ? r.customer
          ? t('reviews.overview.attention.negativeFrom', { rating: r.rating, product: r.productName, customer: r.customer })
          : t('reviews.overview.attention.negative', { rating: r.rating, product: r.productName })
        : r.customer
          ? t('reviews.overview.attention.negativeUnknownFrom', { rating: r.rating, customer: r.customer })
          : t('reviews.overview.attention.negativeUnknown', { rating: r.rating }),
      detail: `${r.title ? `${r.title}: ` : ''}${r.comment}`.slice(0, 160),
      href: listHref(r.isApproved ? 'approved' : 'pending', r.productName ?? undefined),
      action: r.isApproved ? t('reviews.overview.attention.view') : t('reviews.overview.attention.moderate'),
    })
  }
  for (const p of d.products.ratingDrops) {
    items.push({
      key: `drop-${p.id}`,
      tone: 'amber',
      title: t('reviews.overview.attention.dropTitle', { name: p.name, before: rating(p.beforeAvg), after: rating(p.afterAvg) }),
      detail: t('reviews.overview.attention.dropDetail', { count: p.newReviews, shown: count(p.newReviews), average: rating(p.newAvg) }),
      href: ap(`/admin/products/${p.id}`),
      action: t('reviews.overview.attention.openProduct'),
    })
  }
  for (const f of d.forms?.pendingByForm ?? []) {
    items.push({
      key: `form-${f.id}`,
      tone: 'blue',
      title: t('reviews.overview.attention.formTitle', { count: f.pending, shown: count(f.pending) }),
      detail: f.title,
      href: ap(`/admin/review-forms/${f.id}/submissions`),
      action: t('reviews.overview.attention.verify'),
    })
  }
  return items
}

export default function ReviewsOverview() {
  const t = useTranslations('admin.commerce')
  const { count } = useStoreKpiFormats()
  const insights = useReviewsInsights()
  const router = useRouter()
  const searchParams = useSearchParams()
  const storeTz = useStoreConfig().region?.timeZone
  const period = useMemo(
    () => parsePeriod(searchParams.get('from'), searchParams.get('to'), istToday(new Date(), storeTz)),
    [searchParams, storeTz]
  )
  const [data, setData] = useState<ReviewsOverviewData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const filters = useFilterQuery(OVERVIEW_FIELDS, { aliases: REVIEW_ALIASES, search: REVIEW_SEARCH.param, omit: ['from', 'to'] })

  const setPeriod = useCallback(
    (p: Period) => {
      const q = new URLSearchParams(window.location.search)
      q.set('from', p.from)
      q.set('to', p.to)
      router.replace(`${ap('/admin/reviews')}?${q.toString()}`, { scroll: false })
    },
    [router]
  )

  useEffect(() => {
    let live = true
    setLoading(true)
    setError(null)
    api<ReviewsOverviewData>(
      `/api/admin/reviews/overview?from=${period.from}&to=${period.to}${filters ? `&${filters}` : ''}`
    ).then(r => {
      if (!live) return
      if (r.ok) setData(r.data)
      else setError(r.data.error || t('reviews.overview.loadFailed'))
      setLoading(false)
    })
    return () => {
      live = false
    }
  }, [period.from, period.to, filters, t])

  const trendPoints = useMemo<ChartPoint[]>(
    () => (data?.trend ?? []).map(row => ({ label: row.day, reviews: row.reviews, negative: row.negative })),
    [data]
  )
  const ratingPoints = useMemo<ChartPoint[]>(() => {
    const trend = data?.trend ?? []
    const run = runningAverage(trend)
    return trend.map((d, i) => ({ label: d.day, avg: run[i] ?? 0, daily: d.avgRating ?? 0 }))
  }, [data])
  const series = useMemo(() => ({ trend: trendSeries(t), rating: ratingSeries(t) }), [t])

  const header = (
    <>
      <PeriodBar value={period} onChange={setPeriod} actions={<PageInsights config={insights} />} />
      <ListFilters
        entity="reviews"
        fields={OVERVIEW_FIELDS}
        aliases={REVIEW_ALIASES}
        search={REVIEW_SEARCH}
        noun={t('reviews.title')}
        tab="overview"
        period
      />
    </>
  )

  if (error)
    return (
      <div className="space-y-4">
        {header}
        <Banner ok={false}>{error}</Banner>
      </div>
    )
  if (!data) {
    return (
      <div className="space-y-4">
        {header}
        <ReviewsOverviewSkeleton />
      </div>
    )
  }

  const cur = data.kpis.current
  const prev = data.kpis.previous
  const posShare = ratio(cur.positive, cur.reviews)
  const negShare = ratio(cur.negative, cur.reviews)
  const prevPos = ratio(prev.positive, prev.reviews)
  const prevNeg = ratio(prev.negative, prev.reviews)
  const shareDelta = (a: number | null, b: number | null) => (a != null && b ? (a - b) / b : null)
  const f = data.funnel.current
  const fp = data.funnel.previous
  const conv = ratio(f.reviewed, f.orders)
  const attention = buildAttention(data, t, count)

  return (
    <div className={`space-y-5 max-md:space-y-4 ${loading ? 'opacity-70 transition-opacity' : ''}`}>
      <div className="flex flex-wrap items-center justify-between gap-3 [&>*]:min-w-0 [&>*]:max-w-full max-md:[&>*]:w-full">
        {header}
        <p className="text-xs text-foreground-muted">
          {t('reviews.overview.compare', {
            from: data.previous.from,
            to: data.previous.to,
            rating: rating(data.allTime.avgRating),
            count: data.allTime.reviews,
            shown: count(data.allTime.reviews),
          })}
        </p>
      </div>

      <WidgetArea area="reviews.overview.kpis">
        <Kpi
          label={t('reviews.overview.kpi.newReviews')}
          value={count(cur.reviews)}
          delta={change(cur.reviews, prev.reviews)}
          sub={t('reviews.overview.verifiedCount', { count: cur.verified, shown: count(cur.verified) })}
        />
        <Kpi
          label={t('reviews.overview.kpi.avgRating')}
          value={rating(cur.avgRating)}
          delta={ratingDelta(cur.avgRating, prev.avgRating)}
          highlight
        />
        <Kpi
          label={t('reviews.overview.kpi.positive')}
          value={pct(posShare)}
          delta={shareDelta(posShare, prevPos)}
          sub={t('reviews.overview.reviewCount', { count: cur.positive, shown: count(cur.positive) })}
        />
        <Kpi
          label={t('reviews.overview.kpi.negative')}
          value={pct(negShare)}
          delta={shareDelta(negShare, prevNeg)}
          invert
          sub={t('reviews.overview.reviewCount', { count: cur.negative, shown: count(cur.negative) })}
        />
        <Kpi
          label={t('reviews.overview.kpi.withPhotos')}
          value={count(cur.withPhotos)}
          delta={change(cur.withPhotos, prev.withPhotos)}
          sub={t('reviews.overview.ofReviews', { share: pct(ratio(cur.withPhotos, cur.reviews)) })}
        />
        <Kpi
          label={t('reviews.overview.kpi.pending')}
          value={count(data.pending.count)}
          sub={
            data.pending.count
              ? t('reviews.overview.pendingSub', { days: ageDays(data.pending.oldest), negative: count(data.pending.negative) })
              : t('reviews.overview.allCaughtUp')
          }
        />
      </WidgetArea>

      <WidgetArea area="reviews.overview.attention" kind="blocks" cols={1}>
      <Section
        title={t('reviews.overview.needsAttention')}
        action={attention.length ? <Badge tone="amber">{attention.length}</Badge> : undefined}
      >
        {attention.length ? (
          <ul className="divide-y divide-border-default/60">
            {attention.map(a => (
              <li key={a.key} className="flex items-start gap-3 py-2.5">
                <AlertTriangle
                  className={`w-4 h-4 mt-0.5 shrink-0 ${a.tone === 'red' ? 'text-red-500' : a.tone === 'amber' ? 'text-amber-500' : 'text-blue-500'}`}
                />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-foreground">{a.title}</p>
                  {a.detail && <p className="text-xs text-foreground-secondary line-clamp-2">{a.detail}</p>}
                </div>
                <Link
                  href={a.href}
                  className="shrink-0 text-xs font-medium text-accent-500 hover:underline whitespace-nowrap max-md:relative max-md:hit-44"
                >
                  {a.action}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <Empty msg={t('reviews.overview.nothingAttention')} />
        )}
        <p className="mt-3 text-[11px] text-foreground-muted">
          {t('reviews.overview.repliesNote')}
        </p>
      </Section>
      </WidgetArea>

      <WidgetArea area="reviews.overview.charts" kind="blocks" cols={1}>
      <SplitRow
        scroll="narrow"
        wide={
          <Section title={t('reviews.overview.perDay')}>
            <TrendChart points={trendPoints} series={series.trend} height={220} ariaLabel={t('reviews.overview.perDay')} />
          </Section>
        }
        narrow={
          <Section title={t('reviews.overview.distribution')}>
            {cur.reviews ? (
              <Distribution rows={data.distribution} total={cur.reviews} />
            ) : (
              <Empty msg={t('reviews.overview.noReviews')} />
            )}
          </Section>
        }
      />
      </WidgetArea>

      <WidgetArea area="reviews.overview.rating_trend" kind="blocks" cols={1}>
      <Section title={t('reviews.overview.ratingTrend')}>
        {cur.reviews ? (
          <TrendChart
            points={ratingPoints}
            series={series.rating}
            height={180}
            ariaLabel={t('reviews.overview.ratingTrendAria')}
          />
        ) : (
          <Empty msg={t('reviews.overview.noReviews')} />
        )}
      </Section>
      </WidgetArea>

      <WidgetArea area="reviews.overview.requests" kind="blocks" cols={1}>
      <Section
        title={t('reviews.overview.requests')}
        action={
          <Link href={ap('/admin/campaigns')} className="text-xs text-accent-500 hover:underline">
            {t('reviews.overview.campaigns')}
          </Link>
        }
      >
        {f.orders ? (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-3">
              <FunnelStep
                label={t('reviews.overview.funnel.asked')}
                value={f.orders}
                base={f.orders}
                sub={t('reviews.overview.funnel.messages', { count: f.messages, shown: count(f.messages), emails: count(f.emails) })}
              />
              <FunnelStep label={t('reviews.overview.funnel.opened')} value={f.opened} base={f.orders} />
              <FunnelStep label={t('reviews.overview.funnel.clicked')} value={f.clicked} base={f.orders} />
              <FunnelStep label={t('reviews.overview.funnel.reviewed')} value={f.reviewed} base={f.orders} />
            </div>
            <p className="text-xs text-foreground-muted">
              {fp.orders
                ? t('reviews.overview.conversionPrevious', { rate: pct(conv), previous: pct(ratio(fp.reviewed, fp.orders)), count: fp.orders, orders: count(fp.orders) })
                : t('reviews.overview.conversion', { rate: pct(conv) })}
            </p>
          </div>
        ) : (
          <Empty msg={t('reviews.overview.noRequests')} />
        )}
        {data.forms && (
          <WidgetArea area="reviews.overview.requests.kpis" className="mt-4 pt-4 border-t border-border-default grid gap-3 grid-cols-1 sm:grid-cols-3">
            <Kpi
              label={t('reviews.overview.submissions')}
              value={count(data.forms.current.submissions)}
              delta={change(data.forms.current.submissions, data.forms.previous.submissions)}
            />
            <Kpi
              label={t('reviews.overview.couponsIssued')}
              value={count(data.forms.current.coupons)}
              delta={change(data.forms.current.coupons, data.forms.previous.coupons)}
            />
            <Kpi label={t('reviews.overview.waiting')} value={count(data.forms.current.pending)} sub={t('reviews.overview.submittedPeriod')} />
          </WidgetArea>
        )}
      </Section>
      </WidgetArea>

      <WidgetArea area="reviews.overview.products" kind="blocks" cols={3} className="grid grid-cols-1 gap-5 max-md:gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Section title={t('reviews.overview.topRated')}>
          <ProductList
            rows={data.products.top}
            empty={t('reviews.overview.noProductYet', { min: data.products.minReviews })}
            metric={r => t('reviews.overview.ratingFrom', { rating: rating(r.avgRating), total: count(r.reviews) })}
          />
        </Section>
        <Section title={t('reviews.overview.lowestRated')}>
          <ProductList
            rows={data.products.lowest}
            empty={t('reviews.overview.noProductYet', { min: data.products.minReviews })}
            metric={r => t('reviews.overview.ratingFrom', { rating: rating(r.avgRating), total: count(r.reviews) })}
          />
        </Section>
        <Section title={t('reviews.overview.mostNegative')}>
          <ProductList
            rows={data.products.mostNegative}
            empty={t('reviews.overview.noNegative')}
            metric={r => t('reviews.overview.negativeOfNew', { negative: count(r.negative ?? 0), total: count(r.reviews) })}
          />
        </Section>
      </WidgetArea>
      <p className="text-[11px] text-foreground-muted">
        {t('reviews.overview.footnote', { date: data.period.to, min: data.products.minReviews })}
      </p>
    </div>
  )
}
