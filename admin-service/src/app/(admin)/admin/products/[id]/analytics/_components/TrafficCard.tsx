'use client'

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { ChartCard } from '@/components/admin/kit'
import { GRANULARITIES, aggregate, busy, fmtLabel, granularityFor, type Granularity, type TrafficRow } from './analytics'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import type { Period } from '@/lib/overview/period'

const SERIES = [
  { key: 'views', bar: 'bg-blue-500', count: 'text-foreground' },
  { key: 'carts', bar: 'bg-amber-400', count: 'text-amber-500 dark:text-amber-400' },
  { key: 'orders', bar: 'bg-green-500', count: 'text-green-600 dark:text-green-400 font-semibold' },
] as const

/** Views, cart adds and orders per day / week / month as stacked mini bars. */
export function TrafficCard({ series, period }: { series: TrafficRow[]; period?: Period | null }) {
  const t = useTranslations('admin.commerce')
  const locale = useLocale()
  const [picked, setGranularity] = useState<Granularity | null>(null)
  const granularity = picked ?? granularityFor(series.length)
  const [showZeros, setShowZeros] = useState(false)

  const aggregated = aggregate(series, granularity)
  const active = busy(aggregated)
  const hasZeros = active.length < aggregated.length
  const displayed = showZeros ? aggregated : active
  const max = { views: Math.max(...displayed.map(d => d.views), 1), carts: Math.max(...displayed.map(d => d.carts), 1), orders: Math.max(...displayed.map(d => d.orders), 1) }
  // i18n-keys: admin.commerce.products.analytics.showAll.*
  const showAll = t(`products.analytics.showAll.${granularity}`, { count: aggregated.length })

  return (
    <WidgetArea area="products.detail.analytics.traffic" period={period} kind="blocks" cols={1} className="flex flex-col [&>[data-card]]:grow">
    <ChartCard
      title={t('products.analytics.traffic')}
      action={
        <div role="group" aria-label={t('products.analytics.traffic')} className="inline-flex h-control items-center gap-0.5 rounded-lg bg-surface-secondary p-0.5 max-md:p-[3px]">
          {GRANULARITIES.map(g => (
            <button
              key={g}
              onClick={() => setGranularity(g)}
              aria-pressed={granularity === g}
              className={`h-full rounded-md px-2.5 text-xs font-medium transition-colors ${
                granularity === g ? 'bg-surface-elevated text-foreground shadow' : 'text-foreground-muted hover:text-foreground'
              }`}
            >
              {/* i18n-keys: admin.commerce.products.analytics.granularity.* */}
              {t(`products.analytics.granularity.${g}`)}
            </button>
          ))}
        </div>
      }
    >
      {displayed.length === 0 ? (
        <p className="py-2 text-sm text-foreground-muted">
          {t('products.analytics.noActivity')}{' '}
          {hasZeros && (
            <button onClick={() => setShowZeros(true)} className="underline transition-colors hover:text-foreground">
              {showAll}
            </button>
          )}
        </p>
      ) : (
        // Fourteen rows fit; a longer list scrolls in the card, so that the page keeps its shape.
        <div className="space-y-3 md:max-h-[44rem] md:overflow-y-auto">
          {displayed.map(d => (
            <div key={d.date} className="flex items-center gap-3 text-xs">
              <span className={`shrink-0 text-foreground-muted ${granularity === 'weekly' ? 'w-32' : 'w-20'}`}>{fmtLabel(d.date, granularity, locale)}</span>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                {/* i18n-keys: admin.commerce.products.analytics.seriesCount.* */}
                {SERIES.map(s => (
                  <div key={s.key} className="flex h-2.5 items-center gap-1">
                    <div
                      className={`${s.bar} h-full rounded-sm transition-all`}
                      style={{ width: `${(d[s.key] / max[s.key]) * 100}%`, minWidth: d[s.key] > 0 ? '2px' : '0' }}
                      title={t(`products.analytics.seriesCount.${s.key}`, { count: d[s.key] })}
                    />
                    <span className={`w-6 shrink-0 text-[10px] tabular-nums ${s.count}`}>{d[s.key]}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border-default pt-3 text-xs text-foreground-muted">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {/* i18n-keys: admin.commerce.products.analytics.series.* */}
          {SERIES.map(s => (
            <span key={s.key} className="flex items-center gap-1.5">
              <span className={`inline-block h-2.5 w-3 rounded-sm ${s.bar}`} /> {t(`products.analytics.series.${s.key}`)}
            </span>
          ))}
        </div>
        {hasZeros && (
          <button onClick={() => setShowZeros(v => !v)} className="font-medium text-accent-500 transition-colors hover:text-accent-600 max-md:relative max-md:hit-44">
            {showZeros ? t('products.analytics.hideZeroDays') : showAll}
          </button>
        )}
      </div>
    </ChartCard>
    </WidgetArea>
  )
}
