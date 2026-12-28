'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useHasScope } from '@/contexts/AdminScopesContext'
import { ap } from '@/lib/shared/admin-path'
import type { DashboardAnalytics } from '@/lib/queries'
import type { Period } from '@/lib/overview/period'
import { Section, RankedBars, CompactStat, MiniStat, pctStr, Badge } from '@/components/admin/kit'
import { SectionLink } from './SectionLink'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useDashMoney } from './dash-money'

function convTone(v: number | null): 'muted' | 'green' | 'amber' | 'red' {
  if (v == null) return 'muted'
  if (v >= 5) return 'green'
  if (v >= 1) return 'amber'
  return 'red'
}

export default function ProductInsights({ data, host, period }: { data: DashboardAnalytics; host: string; period?: Period | null }) {
  const t = useTranslations('admin.core')
  const { rs, rsCompact, numStr } = useDashMoney()
  const { catalog: c, attention: a, engagement: e, money, topViewed, marginByProduct } = data.insights
  const canInventory = useHasScope('inventory:read')
  const canFinancial = useHasScope('financial:read')
  const canTraffic = useHasScope('traffic:read')
  const soldShare = c.activeProducts > 0 ? Math.round((c.productsSold / c.activeProducts) * 100) : 0

  return (
    <WidgetArea area="dashboard.product" period={period} kind="blocks" cols={4} className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
      <Section title={t('dashboard.product.catalog')} action={<SectionLink href={ap('/admin/products', host)} label={t('dashboard.links.products')} />}>
        <div className="grid grid-cols-2 gap-2">
          <CompactStat label={t('dashboard.product.active')} value={numStr(c.activeProducts)} href={ap('/admin/products', host)} />
          <CompactStat label={t('dashboard.product.soldInRange')} value={numStr(c.productsSold)} sub={t('dashboard.product.ofCatalog', { percent: soldShare })} />
          <CompactStat label={t('dashboard.product.newProducts')} value={numStr(c.newProducts)} sub={t('dashboard.product.published')} />
          <CompactStat
            label={t('dashboard.product.drafts')}
            value={numStr(c.draftProducts)}
            sub={t('dashboard.product.notPublished')}
            tone={c.draftProducts ? 'text-amber-600 dark:text-amber-400' : undefined}
            href={ap('/admin/products', host)}
          />
        </div>
        {canInventory && (
          <div className="mt-3 pt-3 border-t border-border-default space-y-0.5">
            <MiniStat
              label={t('dashboard.product.slowMovers')}
              value={numStr(c.slowMovers)}
              sub={c.slowMovers ? t('dashboard.product.tiedUp', { amount: rsCompact(c.slowMoverValue) }) : undefined}
              tone={c.slowMovers ? 'text-amber-600 dark:text-amber-400' : undefined}
              href={ap('/admin/inventory', host)}
            />
            <MiniStat
              label={t('dashboard.product.restock')}
              value={numStr(a.restockSoon)}
              sub={t('dashboard.product.atSellRate')}
              tone={a.restockSoon ? 'text-red-500' : undefined}
              href={ap('/admin/inventory', host)}
            />
            <MiniStat
              label={t('dashboard.product.sellingOut')}
              value={numStr(a.sellingButOut)}
              tone={a.sellingButOut ? 'text-red-500' : undefined}
              href={ap('/admin/inventory', host)}
            />
            <MiniStat
              label={t('dashboard.product.expiring')}
              value={numStr(a.expiringBatches)}
              sub={a.expiringBatches ? t('dashboard.product.unitsAcross', { count: numStr(Math.round(c.expiringQty)) }) : undefined}
              tone={a.expiringBatches ? 'text-amber-600 dark:text-amber-400' : undefined}
              href={ap('/admin/inventory', host)}
            />
            <MiniStat
              label={t('dashboard.product.expired')}
              value={numStr(a.expiredBatches)}
              tone={a.expiredBatches ? 'text-red-500' : undefined}
              href={ap('/admin/inventory', host)}
            />
          </div>
        )}
      </Section>

      <Section title={t('dashboard.product.viewedVsBought')} action={<SectionLink href={canTraffic ? ap('/admin/traffic', host) : undefined} label={canTraffic ? t('dashboard.links.traffic') : undefined} />}>
        {topViewed.length === 0 ? (
          <p className="text-xs text-foreground-muted py-4 text-center">{t('dashboard.product.noViews')}</p>
        ) : (
          <div className="divide-y divide-border-default">
            {topViewed.map(p => (
              <Link
                key={p.id}
                href={ap(`/admin/products/${p.id}/edit`, host)}
                className="flex items-center gap-3 py-2 max-md:min-h-control group hover:bg-surface-secondary rounded-md px-1 -mx-1 transition-colors"
              >
                <div className="flex-1 min-w-0">
                  <p title={p.name} className="text-xs font-medium text-foreground truncate max-md:whitespace-normal group-hover:text-accent-600 transition-colors">
                    {p.name}
                  </p>
                  <p className="text-[11px] text-foreground-muted tabular-nums">
                    {t('dashboard.product.viewStats', { views: numStr(p.views), sold: numStr(Math.round(p.units)), revenue: rs(p.revenue) })}
                  </p>
                </div>
                <Badge tone={convTone(p.conversion)}>{p.conversion == null ? t('dashboard.product.na') : t('dashboard.product.conv', { percent: p.conversion })}</Badge>
              </Link>
            ))}
          </div>
        )}
      </Section>

      <Section title={canFinancial ? t('dashboard.product.margin') : t('dashboard.product.topSellers')} action={<SectionLink href={ap('/admin/products', host)} label={t('dashboard.links.products')} />}>
        <RankedBars
          barClass="bg-emerald-500"
          items={marginByProduct.map(m => ({
            name: m.name,
            value: m.revenue,
            sub: canFinancial && m.marginPct != null ? t('dashboard.product.marginSub', { amount: rs(m.revenue), percent: m.marginPct }) : rs(m.revenue),
          }))}
        />
        {canFinancial && marginByProduct.length > 0 && (
          <p className="text-[11px] text-foreground-muted mt-3">
            {money.costCoveragePct == null || money.costCoveragePct >= 100
              ? t('dashboard.product.marginNote')
              : t('dashboard.product.costCoverage', { percent: money.costCoveragePct })}
          </p>
        )}
      </Section>

      <Section title={t('dashboard.product.demand')}>
        <div className="space-y-0.5">
          <MiniStat label={t('dashboard.product.wishlist')} value={numStr(e.wishlistAdds)} sub={t('dashboard.product.inRange')} />
          <MiniStat
            label={t('dashboard.product.waitlist')}
            value={numStr(a.backInStockWaitlist)}
            sub={t('dashboard.product.waiting')}
            tone={a.backInStockWaitlist ? 'text-amber-600 dark:text-amber-400' : undefined}
            href={canInventory ? ap('/admin/inventory', host) : undefined}
          />
          <MiniStat label={t('dashboard.product.searches')} value={numStr(e.searches)} sub={t('dashboard.product.inRange')} />
          <MiniStat
            label={t('dashboard.product.noResults')}
            value={numStr(e.zeroResultSearches)}
            sub={e.searches ? t('dashboard.product.ofSearches', { percent: pctStr((e.zeroResultSearches / e.searches) * 100, 0) }) : undefined}
            tone={e.zeroResultSearches ? 'text-red-500' : undefined}
          />
        </div>
        {e.topZeroSearches.length > 0 && (
          <div className="mt-3 pt-3 border-t border-border-default">
            <p className="text-[11px] uppercase tracking-wide text-foreground-muted font-medium mb-1.5">
              {t('dashboard.product.lookedFor')}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {e.topZeroSearches.map(z => (
                <Badge key={z.query}>
                  {z.query} x{z.count}
                </Badge>
              ))}
            </div>
          </div>
        )}
      </Section>
    </WidgetArea>
  )
}
