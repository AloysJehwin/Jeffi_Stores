'use client'

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import AdminSelect from '../AdminSelect'
import { ExportButton } from '../export/ExportButton'
import { useFocusTrap, useScrollLock } from '../kit/dialog'
import { SegmentedControl } from '../kit/segmented'
import { IsoColumns, type IsoDay } from '../dashboard/IsoColumns'
import { acc, CARD_SHADOW, fmtLong, fmtShort, nf, usePrefersReducedMotion } from '../dashboard/viz'
import { dayTotal, INSIGHTS_PERIODS, type InsightsQuery, type InsightsSeries } from '@/lib/insights/series'
import type { FilterValues } from '@/lib/export/types'

export interface InsightsCopy {
  /** What the chart counts: "Orders shipped" reads "Orders shipped per day over 26 weeks". */
  subject: string
  /** Word after a count: "12 shipped". */
  unit: string
  /** Noun under the period total: "orders". */
  noun: string
  /** Empty chart text. */
  empty?: string
}

export interface InsightsFilter {
  /** Accessible name of the select, e.g. "Channel". */
  label: string
  options: { value: string; label: string }[]
  /** Default: the first option. */
  initial?: string
}

/** A key under admin.marketing.insights that replaces the built-in English in the drawer. */
export interface InsightsWord {
  key: string
  values?: Record<string, string | number>
}

export interface InsightsStat {
  label: string
  value: ReactNode
  sub?: string
  accent?: boolean
  labelWord?: InsightsWord
  subWord?: InsightsWord
}

export interface InsightsSection<E = unknown> {
  title: string
  titleWord?: InsightsWord
  render: (s: InsightsSeries<E>, copy: InsightsCopy) => ReactNode
  /** Half width from sm up; two half sections in a row share a line. */
  half?: boolean
}

export interface InsightsConfig<E = unknown> {
  title: string
  copy: InsightsCopy
  /** Fetches the series for a query; null (or a throw) shows the error state. */
  load: (q: InsightsQuery) => Promise<InsightsSeries<E> | null>
  /** Week options, default 13 / 26 / 52. */
  periods?: number[]
  filter?: InsightsFilter
  /** Stat strip; default total, busiest day and streaks from `totals`. */
  stats?: (s: InsightsSeries<E>, copy: InsightsCopy) => InsightsStat[]
  sections?: InsightsSection<E>[]
  /** Export file/report name (default: the title); false hides Export. */
  exportName?: string | false
  /** A page-specific Export (registry key) instead of the shared series export; it gets `weeks=` and `filter=` in its query. */
  exportKey?: string
  /** Include/exclude choices the Export should open with, from the drawer's filter value. */
  exportFilters?: (filter: string | null) => FilterValues | undefined
}

export interface InsightsDrawerProps<E = unknown> extends InsightsConfig<E> {
  open: boolean
  onClose: () => void
  /** Before the date range in the header, e.g. the store name. */
  subtitle?: string
  /** Series already in hand (server render); its weeks + filter become the first query, with no fetch. */
  initial?: InsightsSeries<E> | null
}

const keyOf = (weeks: number, filter: string | null) => `${weeks}|${filter ?? ''}`

export function defaultInsightsStats(s: InsightsSeries<unknown>, copy: InsightsCopy): InsightsStat[] {
  const t = s.totals
  const days = { sub: 'days', subWord: { key: 'stats.days' } }
  return [
    { label: `${s.weeks}-week total`, labelWord: { key: 'stats.weekTotal', values: { weeks: s.weeks } }, value: nf(t.total), sub: copy.noun, accent: true },
    { label: 'Busiest day', labelWord: { key: 'stats.busiestDay' }, value: t.busiestDay ? nf(t.busiestDay.count) : '–', sub: t.busiestDay ? fmtLong(t.busiestDay.date) : undefined },
    { label: 'Longest streak', labelWord: { key: 'stats.longestStreak' }, value: t.longestStreak, ...days },
    { label: 'Current streak', labelWord: { key: 'stats.currentStreak' }, value: t.currentStreak, ...days },
  ]
}

/** Series days as the 3D chart's cells; stacked series become the tooltip split unless a day has its own `top`. */
export function insightsIsoDays(s: Pick<InsightsSeries<unknown>, 'series' | 'days'>): IsoDay[] {
  const split = s.series.length > 1
  return s.days.map(d => ({
    date: d.date,
    value: dayTotal(d),
    parts:
      d.top ??
      (split
        ? s.series
            .map((x, i) => ({ name: x.label, count: d.values[i] ?? 0 }))
            .filter(p => p.count > 0)
            .sort((a, b) => b.count - a.count)
        : undefined),
    note: d.note,
  }))
}

/** The shared series export's query: what the drawer shows, so the file matches it. */
export function insightsExportQuery(title: string, s: InsightsSeries<unknown>, filterLabel?: string): string {
  const q = new URLSearchParams({ title, from: s.from, to: s.to, today: s.today, series: s.series.map(x => `${x.key}:${x.label}`).join('|') })
  if (filterLabel) q.set('filter', filterLabel)
  if (s.days.some(d => d.top?.length)) q.set('top', '1')
  return q.toString()
}

function Stat({ label, value, sub, accent }: InsightsStat) {
  return (
    <div className="min-w-0">
      <p className="truncate text-[11px] text-foreground-muted" title={label}>{label}</p>
      <p className="mt-0.5 text-xl font-semibold tabular-nums leading-tight" style={accent ? { color: acc(600) } : undefined}>
        {value}
      </p>
      {sub && <p className="text-[11px] text-foreground-muted">{sub}</p>}
    </div>
  )
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={`min-w-0 rounded-2xl bg-surface-elevated p-4 ${CARD_SHADOW}`}>
      <h3 className="mb-2 text-xs font-semibold text-foreground">{title}</h3>
      {children}
    </section>
  )
}

function Skeleton() {
  return (
    <div data-skeleton="" aria-hidden="true" className="space-y-4 animate-pulse">
      <div className="aspect-[600/340] rounded-xl bg-surface-secondary" />
      <div className="grid grid-cols-2 gap-3">
        <div className="h-36 rounded-2xl bg-surface-secondary" />
        <div className="h-36 rounded-2xl bg-surface-secondary" />
      </div>
      <div className="h-40 rounded-2xl bg-surface-secondary" />
    </div>
  )
}

/** Right-hand sheet (full screen on phones): the 3D / grid chart of a page's daily series, its stats and breakdowns. */
export function InsightsDrawer<E = unknown>({
  open,
  onClose,
  subtitle,
  initial = null,
  title,
  copy,
  load,
  periods = INSIGHTS_PERIODS,
  filter,
  stats = defaultInsightsStats,
  sections = [],
  exportName,
  exportKey,
  exportFilters,
}: InsightsDrawerProps<E>) {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  // i18n-keys: admin.marketing.insights.*
  const say = (word: InsightsWord | undefined, english: string) => (word ? t(`insights.${word.key}`, word.values) : english)
  const panel = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const reduced = usePrefersReducedMotion()
  const [mode, setMode] = useState<'3d' | 'grid'>(() => (typeof window !== 'undefined' && window.innerWidth < 640 ? 'grid' : '3d'))
  const [weeks, setWeeks] = useState(() => initial?.weeks ?? (periods.includes(26) ? 26 : periods[0]))
  const [filterValue, setFilterValue] = useState<string | null>(() => (filter ? initial?.filter ?? filter.initial ?? filter.options[0]?.value ?? null : null))
  const [data, setData] = useState<{ key: string; series: InsightsSeries<E> } | null>(() => (initial ? { key: keyOf(initial.weeks, filterValue), series: initial } : null))
  const [failed, setFailed] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [entered, setEntered] = useState(false)
  const [mounted, setMounted] = useState(open)
  const loadRef = useRef(load)
  useScrollLock(open)
  useFocusTrap(open, panel)

  const key = keyOf(weeks, filterValue)
  const stale = open && data?.key !== key
  useEffect(() => {
    loadRef.current = load
  })
  useEffect(() => {
    if (!stale) return
    let live = true
    setFailed(null)
    Promise.resolve()
      .then(() => loadRef.current({ weeks, filter: filterValue }))
      .then(
        s => {
          if (!live) return
          if (s) setData({ key, series: s })
          else setFailed(key)
        },
        () => live && setFailed(key)
      )
    return () => {
      live = false
    }
  }, [stale, key, weeks, filterValue, attempt])

  useEffect(() => {
    if (open) setMounted(true)
    else if (reduced) setMounted(false)
    else {
      const id = setTimeout(() => setMounted(false), 200)
      return () => clearTimeout(id)
    }
  }, [open, reduced])
  useEffect(() => {
    if (!open) {
      setEntered(false)
      return
    }
    if (reduced) {
      setEntered(true)
      return
    }
    const id = requestAnimationFrame(() => setEntered(true))
    return () => cancelAnimationFrame(id)
  }, [open, reduced])
  useEffect(() => {
    if (open && typeof window !== 'undefined') setMode(window.innerWidth < 640 ? 'grid' : '3d')
  }, [open])

  const series = data?.series ?? null
  const isoDays = useMemo(() => (series ? insightsIsoDays(series) : []), [series])
  if ((!open && !mounted) || typeof document === 'undefined') return null

  const error = failed === key
  const loading = stale && !error
  const rows: InsightsSection<E>[][] = []
  for (const s of sections) {
    const last = rows[rows.length - 1]
    if (s.half && last?.length === 1 && last[0].half) last.push(s)
    else rows.push([s])
  }
  const iconBtn = 'inline-flex h-control w-control items-center justify-center rounded-lg text-foreground-muted transition-colors hover:bg-surface-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 disabled:pointer-events-none disabled:opacity-40'
  const weekOptions = periods.includes(weeks) ? periods : [...periods, weeks].sort((a, b) => a - b)
  const range = series ? `${fmtShort(series.from)} – ${fmtShort(series.to)}` : t('insights.lastWeeks', { weeks })

  return createPortal(
    <div
      className="fixed inset-0 z-[1000]"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onKeyDown={e => {
        if (e.key !== 'Escape') return
        e.stopPropagation()
        // An open select closes itself first.
        if ((e.target as HTMLElement).getAttribute?.('aria-expanded') !== 'true') onClose()
      }}
    >
      <div className="absolute inset-0 bg-black/40" style={{ opacity: entered ? 1 : 0, transition: reduced ? undefined : `opacity ${entered ? 280 : 200}ms` }} onClick={onClose} />
      <div
        ref={panel}
        tabIndex={-1}
        className="absolute inset-y-0 end-0 flex w-full flex-col bg-surface outline-none md:max-w-[560px] md:rounded-s-2xl md:shadow-2xl"
        style={{ transform: entered ? 'translateX(0)' : 'translateX(100%)', transition: reduced ? undefined : `transform ${entered ? '280ms cubic-bezier(0.23,1,0.32,1)' : '200ms ease-in'}` }}
      >
        <header className="px-5 pb-3 pt-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 id={titleId} className="text-base font-semibold text-foreground">
                {title}
              </h2>
              <p className="mt-0.5 truncate text-[11px] text-foreground-muted" title={`${subtitle ? `${subtitle} · ` : ''}${range}`}>
                {subtitle ? `${subtitle} · ` : ''}
                {range}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {exportKey ? (
                <ExportButton exportKey={exportKey} query={`weeks=${weeks}&filter=${encodeURIComponent(filterValue ?? '')}`} filters={exportFilters?.(filterValue)} />
              ) : (
                exportName !== false &&
                series && <ExportButton exportKey="insights.series" query={insightsExportQuery(exportName || title, series, filter?.options.find(o => o.value === filterValue)?.label)} rows={series.days} />
              )}
              <button type="button" aria-label={tc('actions.close')} title={tc('actions.close')} onClick={onClose} className={iconBtn}>
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <SegmentedControl
              ariaLabel={t('insights.chartView')}
              options={[
                { value: '3d' as const, label: t('insights.mode3d') },
                { value: 'grid' as const, label: t('insights.modeGrid') },
              ]}
              value={mode}
              onChange={setMode}
            />
            <AdminSelect sm ariaLabel={t('insights.period')} className="w-36" value={String(weeks)} options={weekOptions.map(p => ({ value: String(p), label: t('insights.lastWeeks', { weeks: p }) }))} onChange={v => setWeeks(Number(v))} />
            {filter && <AdminSelect sm ariaLabel={filter.label} className="w-36 sm:ms-auto" value={filterValue ?? ''} options={filter.options} onChange={setFilterValue} />}
          </div>
        </header>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]" aria-busy={loading}>
          {error ? (
            <div role="alert" className={`rounded-2xl bg-surface-elevated px-4 py-10 text-center ${CARD_SHADOW}`}>
              <p className="text-sm text-foreground">{t('insights.unavailable')}</p>
              <button type="button" onClick={() => setAttempt(n => n + 1)} className="control-sm mt-3 border border-border-default bg-surface-elevated text-foreground hover:bg-surface-secondary">
                {tc('actions.retry')}
              </button>
            </div>
          ) : (
            <>
              {series && (
                <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4" data-stats="">
                  {stats(series, copy).map(s => (
                    <Stat key={s.label} {...s} label={say(s.labelWord, s.label)} sub={s.sub === undefined ? undefined : say(s.subWord, s.sub)} />
                  ))}
                </div>
              )}
              {loading || !series ? (
                <Skeleton />
              ) : (
                <>
                  <div className={`rounded-2xl bg-surface-elevated p-3 ${CARD_SHADOW}`}>
                    <IsoColumns days={isoDays} mode={mode} today={series.today} subject={copy.subject} unit={copy.unit} emptyText={copy.empty ?? t('insights.emptyRange')} />
                  </div>
                  {rows.map(row =>
                    row.length === 2 ? (
                      <div key={row[0].title} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        {row.map(s => (
                          <Panel key={s.title} title={say(s.titleWord, s.title)}>
                            {s.render(series, copy)}
                          </Panel>
                        ))}
                      </div>
                    ) : (
                      <Panel key={row[0].title} title={say(row[0].titleWord, row[0].title)}>
                        {row[0].render(series, copy)}
                      </Panel>
                    )
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  )
}
