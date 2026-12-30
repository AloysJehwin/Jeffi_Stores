'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { AlertTriangle, AlertCircle, Info, CheckCircle2, RefreshCw, CalendarDays, ChevronDown } from 'lucide-react'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { PERIOD_PRESETS, addDays, istToday, matchPreset, parsePeriod, presetRange, previousPeriod, type Period, type PeriodPreset } from '@/lib/overview/period'
import { api, TabActionsPortal } from './core'
import { useOwnCard } from './own-card'
import DatePicker, { formatDisplay } from '@/components/ui/DatePicker'
import Popover from '@/components/ui/Popover'
import { SegmentedControl } from './segmented'
import { useLiveRefresh } from '@/lib/client/live-refresh'

// Shared pieces for admin overview tabs: the period bar (presets + custom, kept in ?from&to), a
// loader that only ever returns data fetched for the current URL, and the needs-attention list.

/** Today, the financial year's first month and the zone on the store's clock (India's while no region is known). */
export function useStoreDay(): { today: string; fyStartMonth?: number; timeZone?: string } {
  const region = useStoreConfig().region
  return { today: istToday(new Date(), region?.timeZone), fyStartMonth: region?.fyStartMonth, timeZone: region?.timeZone }
}

/** The period from ?from&to (default 30 days) and a setter that keeps other query params. */
export function usePeriod(fallback: PeriodPreset = '30d'): [Period, (p: Period) => void] {
  const sp = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const { today, fyStartMonth } = useStoreDay()
  const period = parsePeriod(sp.get('from'), sp.get('to'), today, fallback, fyStartMonth)
  const set = useCallback(
    (p: Period) => {
      const q = new URLSearchParams(sp.toString())
      q.set('from', p.from)
      q.set('to', p.to)
      router.replace(`${pathname}?${q}`, { scroll: false })
    },
    [sp, router, pathname]
  )
  return [period, set]
}

const INLINE: PeriodPreset[] = ['today', 'yesterday', '7d', '30d', 'last_month']
/** A page's own preset, in place of the standard ones (GST returns go by month and quarter). */
export type OwnPreset = { id: string; label: string; range: Period }

/** `actions` sit at the right of the bar, before Refresh (e.g. the page's insights button). */
/** `tour` names the controls for a page tour; they render in the tab line, away from where PeriodBar sits. */
/** `compact`: only the menu button at every width, beside tabs that fill most of the line. */
export function PeriodBar({ value, onChange, onRefresh, busy, actions, compare = true, tour, presets, compact }: { value: Period; onChange: (p: Period) => void; onRefresh?: () => void; busy?: boolean; actions?: ReactNode; compare?: boolean; tour?: string; presets?: OwnPreset[]; compact?: boolean }) {
  return <PeriodControls value={value} onChange={p => p && onChange(p)} onRefresh={onRefresh} busy={busy} actions={actions} compare={compare} tour={tour} presets={presets} compact={compact} />
}

export type PeriodBasis = { id: string; label: string }

/** A list tab's period: the same bar plus All time (null), over one of the list's dates (`bases`, picked in the menu). */
export function ListPeriodBar({
  value,
  onChange,
  allowAll = true,
  bases,
  basis,
  onBasis,
}: {
  value: Period | null
  onChange: (p: Period | null) => void
  allowAll?: boolean
  bases?: PeriodBasis[]
  basis?: string
  onBasis?: (id: string) => void
}) {
  return <PeriodControls value={value} onChange={onChange} allowAll={allowAll} bases={bases} basis={basis} onBasis={onBasis} />
}

/** DaysBar's last n days as store days, today the last (as a list's windowDays): the period its page's cards follow. */
export function useDaysPeriod(days: number): Period {
  const { today } = useStoreDay()
  return useMemo(() => ({ from: addDays(today, 1 - days), to: today }), [today, days])
}

/** Figures that only know "the last n days": the presets on the tab line, where PeriodBar stands. `busy` holds them while a load runs. */
export function DaysBar({ value, onChange, days = [7, 30, 90], actions, busy }: { value: number; onChange: (days: number) => void; days?: readonly number[]; actions?: ReactNode; busy?: boolean }) {
  const t = useTranslations('admin.kit')
  return (
    <TabActionsPortal>
      <div className="flex items-center justify-end gap-1.5 max-md:w-full">
        <SegmentedControl
          ariaLabel={t('period.presetsLabel')}
          className="shrink-0 max-md:me-auto"
          options={days.map(n => ({ value: String(n), label: t('stats.daysShort', { days: n }) }))}
          value={String(value)}
          onChange={v => onChange(Number(v))}
          disabled={busy}
        />
        {actions && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>}
      </div>
    </TabActionsPortal>
  )
}

function PeriodControls({
  value,
  onChange,
  onRefresh,
  busy,
  actions,
  allowAll,
  compare,
  bases,
  basis,
  onBasis,
  tour,
  presets,
  compact,
}: {
  value: Period | null
  onChange: (p: Period | null) => void
  onRefresh?: () => void
  busy?: boolean
  actions?: ReactNode
  allowAll?: boolean
  compare?: boolean
  bases?: PeriodBasis[]
  basis?: string
  onBasis?: (id: string) => void
  tour?: string
  presets?: OwnPreset[]
  compact?: boolean
}) {
  const t = useTranslations('admin.kit')
  const { today, fyStartMonth } = useStoreDay()
  const own = (id: string) => presets?.find(p => p.id === id)
  // i18n-keys: admin.kit.period.presets.*
  const label = (id: string) => own(id)?.label ?? (id === 'all' ? t('period.all') : t(`period.presets.${id}`))
  const active = !value ? 'all' : presets ? (presets.find(p => p.range.from === value.from && p.range.to === value.to)?.id ?? null) : matchPreset(value, today, fyStartMonth)
  const pick = (id: string) => onChange(own(id)?.range ?? (id === 'all' ? null : presetRange(id as PeriodPreset, today, fyStartMonth)))
  const all = allowAll ? ['all'] : []
  const inline = presets ? presets.map(p => p.id) : [...all, ...INLINE]
  const choices = presets ? inline : [...all, ...PERIOD_PRESETS.map(p => p.id)]
  return (
    <TabActionsPortal>
      {/* Phones: the tools line, the period at its start and the page's tools at its end (infra/docs/MOBILE_UI.md). */}
      <div data-tour={tour} className="flex items-center justify-end gap-1.5 max-md:w-full">
        {!compact && (
          <SegmentedControl
            ariaLabel={t('period.presetsLabel')}
            className="hidden shrink-0 xl:inline-flex [[data-tight]_&]:hidden"
            options={inline.map(id => ({ value: id, label: label(id) }))}
            value={active}
            onChange={pick}
          />
        )}
        <PeriodMenu value={value} onChange={onChange} active={active} label={label} pick={pick} choices={choices} compact={compact} compare={compare} bases={bases} basis={basis} onBasis={onBasis} />
        {actions && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>}
        {onRefresh && (
          <button type="button" onClick={onRefresh} aria-label={t('period.refresh')} className="control-md control-icon shrink-0 text-foreground-muted hover:text-foreground hover:bg-surface-elevated">
            <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />
          </button>
        )}
      </div>
    </TabActionsPortal>
  )
}

/** One button for the period: the range (or, when narrow, the preset), opening every preset and the dates. */
function PeriodMenu({
  value,
  onChange,
  active,
  label,
  pick,
  choices,
  compact,
  compare,
  bases,
  basis,
  onBasis,
}: {
  value: Period | null
  onChange: (p: Period | null) => void
  active: string | null
  label: (id: string) => string
  pick: (id: string) => void
  choices: string[]
  compact?: boolean
  compare?: boolean
  bases?: PeriodBasis[]
  basis?: string
  onBasis?: (id: string) => void
}) {
  const t = useTranslations('admin.kit')
  const locale = useLocale()
  const [open, setOpen] = useState(false)
  const btn = useRef<HTMLButtonElement>(null)
  const day = (d: string) => formatDisplay(d, locale) || d
  const range = value ? `${day(value.from)} – ${day(value.to)}` : t('period.all')
  const prev = value && compare ? previousPeriod(value) : null
  const versus = prev ? t('period.versus', { from: day(prev.from), to: day(prev.to) }) : undefined
  const { today } = useStoreDay()
  const many = !!bases && bases.length > 1 && !!onBasis
  const on = many ? bases.find(b => b.id === basis) : undefined
  return (
    <div className="relative shrink-0 max-md:me-auto">
      <button
        ref={btn}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={t('period.choose')}
        title={versus}
        onClick={() => setOpen(o => !o)}
        className={`control-md inline-flex items-center gap-1.5 whitespace-nowrap border text-xs max-md:gap-1 max-md:px-2 ${open ? 'border-accent-500/50 bg-accent-500/5 text-accent-600' : 'border-border-default text-foreground-secondary hover:bg-surface-secondary'}`}
      >
        <CalendarDays className="h-4 w-4 shrink-0" />
        {on && <span className="hidden text-foreground-muted xl:inline [[data-tight]_&]:hidden">{on.label}:</span>}
        <span className={`max-md:max-w-[6.5rem] max-md:truncate ${compact ? '' : 'xl:hidden [[data-tight]_&]:inline'}`}>{active ? label(active) : range}</span>
        {!compact && <span className="hidden tabular-nums xl:inline [[data-tight]_&]:hidden">{range}</span>}
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-foreground-muted max-md:hidden" />
      </button>
      <Popover open={open} anchor={btn} placement="bottom-end" onDismiss={() => setOpen(false)} role="dialog" aria-label={t('period.choose')} className="w-80 max-w-[calc(100vw-1rem)] rounded-xl border border-border-default bg-surface-elevated p-3 shadow-lg">
          {many && (
            <div className="mb-3 border-b border-border-default pb-3">
              <span className="text-[11px] text-foreground-muted">{t('period.dateBy')}</span>
              <div role="group" aria-label={t('period.dateBy')} className="mt-1 flex flex-wrap gap-1">
                {bases.map(b => (
                  <button
                    key={b.id}
                    type="button"
                    aria-pressed={b.id === basis}
                    onClick={() => onBasis(b.id)}
                    className={`rounded-md border px-2 py-1 max-md:min-h-control text-xs font-medium ${b.id === basis ? 'border-accent-500 bg-accent-500/10 text-accent-600' : 'border-border-default text-foreground-secondary hover:bg-surface-secondary'}`}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-1">
            {choices.map(id => (
              <button
                key={id}
                type="button"
                aria-pressed={active === id}
                onClick={() => {
                  pick(id)
                  setOpen(false)
                }}
                className={`rounded-md px-2 py-1.5 max-md:min-h-control text-start text-xs font-medium ${active === id ? 'bg-accent-500 text-white' : 'text-foreground-secondary hover:bg-surface-secondary'}`}
              >
                {label(id)}
              </button>
            ))}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-border-default pt-3 text-xs">
            <div className="min-w-0 space-y-1">
              <span className="text-[11px] text-foreground-muted">{t('period.from')}</span>
              <DatePicker aria-label={t('period.from')} className="w-full" value={value?.from ?? ''} max={value?.to ?? today} placeholder={t('period.from')} onChange={v => v && onChange({ from: v, to: value?.to ?? today })} />
            </div>
            <div className="min-w-0 space-y-1">
              <span className="text-[11px] text-foreground-muted">{t('period.to')}</span>
              <DatePicker aria-label={t('period.to')} className="w-full" value={value?.to ?? ''} min={value?.from} max={today} placeholder={t('period.to')} onChange={v => v && onChange({ from: value?.from ?? v, to: v })} />
            </div>
          </div>
          {versus && <p className="mt-2 text-[11px] text-foreground-muted">{versus}</p>}
      </Popover>
    </div>
  )
}

/** GET `url` and keep the result tagged with the url it came from, so a slow response for an old
 * period or tab is never shown under a new one. */
export function useOverviewData<T = any>(url: string | null): { data: T | null; error: string | null; loading: boolean; reload: () => void } {
  const [state, setState] = useState<{ url: string; data?: T; error?: string } | null>(null)
  const [key, setKey] = useState(0)
  const t = useTranslations('admin.kit')
  const failed = t('period.failed')
  // A live refresh reads again quietly: the numbers shown stay when the read fails.
  const quietRef = useRef(false)
  const stateRef = useRef(state)
  stateRef.current = state
  useLiveRefresh(() => {
    quietRef.current = true
    setKey(k => k + 1)
  }, !!url)
  useEffect(() => {
    if (!url) return
    let live = true
    const quiet = quietRef.current && stateRef.current?.url === url && stateRef.current.data !== undefined
    quietRef.current = false
    api<T>(url).then(r => {
      if (!live || (quiet && !r.ok)) return
      setState(r.ok ? { url, data: r.data } : { url, error: (r.data as any)?.error || failed })
    })
    return () => {
      live = false
    }
  }, [url, key, failed])
  const mine = state && state.url === url ? state : null
  return { data: (mine?.data as T) ?? null, error: mine?.error ?? null, loading: !!url && !mine, reload: () => setKey(k => k + 1) }
}

import type { AttentionItem } from '@/lib/overview/attention'
import { attentionText } from '@/lib/overview/attention-text'
export type { AttentionItem }

const SEV = {
  critical: { Icon: AlertCircle, cls: 'text-red-500' },
  warning: { Icon: AlertTriangle, cls: 'text-amber-500' },
  info: { Icon: Info, cls: 'text-blue-500' },
}

export function AttentionList({ items, title, empty }: { items: AttentionItem[]; title?: string; empty?: string }) {
  const t = useTranslations('admin.kit')
  const core = useTranslations('admin.core')
  const { attrs, note, titleIcon } = useOwnCard()
  return (
    <div {...attrs} data-card="" className="bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5">
      <h3 className="text-sm font-semibold uppercase tracking-wide text-foreground mb-3">
        {titleIcon}
        {title ?? t('period.needsAttention')}
        {note}
      </h3>
      {items.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-green-600 dark:text-green-400">
          <CheckCircle2 className="w-4 h-4" />
          {empty ?? t('period.allClear')}
        </p>
      ) : (
        <ul className="divide-y divide-border-default">
          {items.map(it => {
            const { Icon, cls } = SEV[it.severity]
            const text = attentionText(core, it)
            const body = (
              <div className="flex items-start gap-2 py-2 max-md:py-3">
                <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${cls}`} />
                <div className="min-w-0 break-words">
                  <p className="text-sm text-foreground">{text.title}</p>
                  {text.sub && <p className="text-xs text-foreground-muted">{text.sub}</p>}
                </div>
              </div>
            )
            return <li key={it.key}>{it.href ? <Link href={it.href} className="block hover:bg-surface-secondary rounded-md px-1 -mx-1">{body}</Link> : body}</li>
          })}
        </ul>
      )}
    </div>
  )
}

/** Overview body skeleton while loading. */
export function OverviewSkeleton() {
  return (
    <div className="space-y-4 animate-pulse">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="h-24 rounded-xl bg-surface-elevated border border-border-default" />
        ))}
      </div>
      <div className="h-64 rounded-xl bg-surface-elevated border border-border-default" />
    </div>
  )
}
