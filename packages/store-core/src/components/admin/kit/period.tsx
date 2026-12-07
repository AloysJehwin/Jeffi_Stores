'use client'

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { AlertTriangle, AlertCircle, Info, CheckCircle2, RefreshCw } from 'lucide-react'
import { PERIOD_PRESETS, matchPreset, parsePeriod, previousPeriod, type Period, type PeriodPreset } from '@/lib/overview/period'
import { api, TabActionsPortal } from './core'
import DatePicker, { formatDisplay } from '@/components/ui/DatePicker'
import { SegmentedControl } from './segmented'

// Shared pieces for admin overview tabs: the period bar (presets + custom, kept in ?from&to), a
// loader that only ever returns data fetched for the current URL, and the needs-attention list.

/** The period from ?from&to (default 30 days) and a setter that keeps other query params. */
export function usePeriod(fallback: PeriodPreset = '30d'): [Period, (p: Period) => void] {
  const sp = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const period = parsePeriod(sp.get('from'), sp.get('to'), undefined, fallback)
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

/** `actions` sit at the right of the bar, before Refresh (e.g. the page's insights button). */
export function PeriodBar({ value, onChange, onRefresh, busy, actions }: { value: Period; onChange: (p: Period) => void; onRefresh?: () => void; busy?: boolean; actions?: ReactNode }) {
  const t = useTranslations('admin.kit')
  const locale = useLocale()
  const active = matchPreset(value)
  const prev = previousPeriod(value)
  const versus = t('period.versus', { from: formatDisplay(prev.from, locale) || prev.from, to: formatDisplay(prev.to, locale) || prev.to })
  return (
    <TabActionsPortal>
      <div className="flex min-w-0 max-w-full flex-wrap items-center justify-end gap-2">
        <SegmentedControl
          ariaLabel={t('period.presetsLabel')}
          // i18n-keys: admin.kit.period.presets.*
          options={PERIOD_PRESETS.map(p => ({ value: p.id, label: t(`period.presets.${p.id}`) }))}
          value={active}
          onChange={id => onChange(parsePeriod(null, null, undefined, id))}
        />
        <div className="flex flex-wrap items-center justify-end gap-1 text-xs" title={versus}>
          <DatePicker aria-label={t('period.from')} value={value.from} max={value.to} onChange={v => v && onChange({ from: v, to: value.to })} />
          <span className="text-foreground-muted">{t('period.between')}</span>
          <DatePicker aria-label={t('period.to')} value={value.to} min={value.from} onChange={v => v && onChange({ from: value.from, to: v })} />
        </div>
        <span className="hidden text-xs text-foreground-muted 2xl:inline">{versus}</span>
        {actions && <div className="flex max-w-full flex-wrap items-center justify-end gap-2">{actions}</div>}
        {onRefresh && (
          <button type="button" onClick={onRefresh} aria-label={t('period.refresh')} className="control-md control-icon text-foreground-muted hover:text-foreground hover:bg-surface-elevated">
            <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />
          </button>
        )}
      </div>
    </TabActionsPortal>
  )
}

/** GET `url` and keep the result tagged with the url it came from, so a slow response for an old
 * period or tab is never shown under a new one. */
export function useOverviewData<T = any>(url: string | null): { data: T | null; error: string | null; loading: boolean; reload: () => void } {
  const [state, setState] = useState<{ url: string; data?: T; error?: string } | null>(null)
  const [key, setKey] = useState(0)
  const t = useTranslations('admin.kit')
  const failed = t('period.failed')
  useEffect(() => {
    if (!url) return
    let live = true
    api<T>(url).then(r => {
      if (!live) return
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
  return (
    <div className="bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5">
      <h3 className="text-sm font-semibold uppercase tracking-wide text-foreground mb-3">{title ?? t('period.needsAttention')}</h3>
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
              <div className="flex items-start gap-2 py-2">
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
