import type { InsightsSeries } from '@/lib/insights/series'
import type { InsightsStat, InsightsWord } from '@/components/admin/insights'
import { fmtLong, nf } from '@/components/admin/dashboard/viz'

export interface SeriesSum {
  key: string
  label: string
  total: number
}

/** The period sum of each series. */
export function seriesSums(s: Pick<InsightsSeries, 'series' | 'days'>): SeriesSum[] {
  return s.series.map((x, i) => ({ key: x.key, label: x.label, total: Math.round(s.days.reduce((n, d) => n + (d.values[i] ?? 0), 0) * 100) / 100 }))
}

/** `part` as a percentage of `whole`, one decimal; null when there is no whole. */
export function percentOf(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 1000) / 10 : null
}

const weeksSub = (weeks: number) => ({ sub: `${weeks} weeks`, subWord: { key: 'stats.weeks', values: { count: weeks } } })

const busiestDay = (s: InsightsSeries): InsightsStat => {
  const b = s.totals.busiestDay
  const labelWord: InsightsWord = { key: 'stats.busiestDay' }
  return { label: 'Busiest day', labelWord, value: b ? nf(b.count) : '–', sub: b ? fmtLong(b.date) : undefined }
}

export interface PageStatsOpts {
  /** A rate stat: series index `of` as a share of series index `over`, e.g. conversions over sends. */
  rate?: { label: string; of: number; over: number }
}

/** The stat strip for a page's series: each series' period sum (two with a rate, else up to three), an optional rate and the busiest day. */
export function pageStats(s: InsightsSeries, opts: PageStatsOpts = {}): InsightsStat[] {
  const sums = seriesSums(s)
  const out: InsightsStat[] = sums.slice(0, opts.rate ? 2 : 3).map((x, i) => ({ label: x.label, value: nf(x.total), ...weeksSub(s.weeks), accent: i === 0 }))
  if (opts.rate) {
    const p = percentOf(sums[opts.rate.of]?.total ?? 0, sums[opts.rate.over]?.total ?? 0)
    const part = (sums[opts.rate.of]?.label ?? '').toLowerCase()
    const whole = (sums[opts.rate.over]?.label ?? '').toLowerCase()
    out.push({ label: opts.rate.label, value: p == null ? '–' : `${p}%`, sub: `${part} of ${whole}`, subWord: { key: 'stats.partOfWhole', values: { part, whole } } })
  }
  out.push(busiestDay(s))
  return out
}

export interface PartStatsOpts {
  totalLabel: string
  /** Index of the series whose share of the total is the rate. */
  partIndex: number
  partLabel: string
  rateLabel: string
}

/** The stat strip when the series stack to one total (sends, messages) and one part of it matters (conversions, failures). */
export function partStats(s: InsightsSeries, o: PartStatsOpts): InsightsStat[] {
  const sums = seriesSums(s)
  const total = sums.reduce((n, x) => n + x.total, 0)
  const part = sums[o.partIndex]?.total ?? 0
  const rate = percentOf(part, total)
  const label = o.totalLabel.toLowerCase()
  return [
    { label: o.totalLabel, value: nf(total), ...weeksSub(s.weeks), accent: true },
    { label: o.partLabel, value: nf(part), ...weeksSub(s.weeks) },
    { label: o.rateLabel, value: rate == null ? '–' : `${rate}%`, sub: `of ${label}`, subWord: { key: 'stats.ofLabel', values: { label } } },
    busiestDay(s),
  ]
}
