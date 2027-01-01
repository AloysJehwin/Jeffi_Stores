'use client'

import { useTranslations } from 'next-intl'
import { Section, numStr, pct } from '@/components/admin/kit'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { ratio, type Period } from '@/lib/overview/period'
import type { AnalyticsData } from './analytics'

/** Views, what of them came into a cart, and what was ordered. Each bar against the longest, each share of the step before. */
export function FunnelCard({ totals, period }: { totals: AnalyticsData['totals']; period?: Period | null }) {
  const t = useTranslations('admin.commerce')
  const cur = useStoreConfig().region?.currency
  // An ordered cart is empty again: its order stands for it.
  const carts = totals.cartAdds + totals.orders
  const steps = [
    { key: 'views', label: t('products.analytics.views'), count: totals.views, color: 'bg-blue-500' },
    { key: 'carts', label: t('products.analytics.inCarts'), count: carts, color: 'bg-amber-400' },
    { key: 'orders', label: t('products.analytics.orders'), count: totals.orders, color: 'bg-green-500' },
  ]
  const most = Math.max(1, ...steps.map(s => s.count))
  return (
    <WidgetArea area="products.detail.analytics.funnel" period={period} kind="blocks" cols={1}>
      <Section key="funnel" title={t('products.analytics.funnel')}>
        <ul className="space-y-3">
          {steps.map((s, i) => {
            const of = i && steps[i - 1].count ? ratio(s.count, steps[i - 1].count) : null
            return (
              <li key={s.key} className="space-y-1">
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="min-w-0 text-foreground">{s.label}</span>
                  <span className="shrink-0 tabular-nums">
                    {/* Counter sales have no view: no share above all of them. */}
                    {of != null && of <= 1 && <span className="me-2 text-xs text-foreground-muted">{pct(of)}</span>}
                    <span className="font-semibold text-foreground">{numStr(s.count, cur)}</span>
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-surface-secondary">
                  <div className={`h-full rounded-full ${s.color}`} style={{ width: `${(s.count / most) * 100}%` }} />
                </div>
              </li>
            )
          })}
        </ul>
      </Section>
    </WidgetArea>
  )
}
