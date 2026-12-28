'use client'

import { useTranslations } from 'next-intl'
import { useHasScope } from '@/contexts/AdminScopesContext'
import { ap } from '@/lib/shared/admin-path'
import type { DashboardAnalytics } from '@/lib/queries'
import type { Period } from '@/lib/overview/period'
import { Section, DonutSplit, RankedBars, HourBars, CompactStat, MiniStat, pctStr, delta } from '@/components/admin/kit'
import { SectionLink } from './SectionLink'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { addressHasRegion } from '@/lib/shared/address-formats'
import { MARKETPLACE_LABELS } from '@/lib/marketplace/sources'
import { useDashMoney } from './dash-money'

export default function GrowthInsights({ data, host, period }: { data: DashboardAnalytics; host: string; period?: Period | null }) {
  const t = useTranslations('admin.core')
  const tc = useTranslations('admin.customers')
  const { rs, rsCompact, numStr } = useDashMoney()
  // GST and cash on delivery are for stores in India.
  const india = useStoreIsIndia()
  const sourceLabels: Record<string, string> = {
    online: t('dashboard.growth.sources.online'),
    offline: t('dashboard.growth.sources.offline'),
    pos: t('dashboard.growth.sources.pos'),
    business: t('dashboard.growth.sources.business'),
    ...MARKETPLACE_LABELS,
  }
  const sourceLabel = (s: string) => sourceLabels[s] || s.replace(/_/g, ' ')
  const {
    conversion: cv,
    engagement: e,
    promotions: p,
    carts: k,
    health: h,
    cash,
    attention: a,
    byHour,
    trafficByHour,
    bySource,
    topStates,
    topCities,
  } = data.insights
  // A country whose addresses name no state (most of Europe) ranks its towns.
  const region = useStoreConfig().region
  const byTown = !!region && !addressHasRegion(region.country)
  const places = byTown
    ? (topCities ?? []).map(c => ({ name: c.city, orders: c.orders, revenue: c.revenue }))
    : topStates.map(s => ({ name: s.state, orders: s.orders, revenue: s.revenue }))
  const canCustomers = useHasScope('customers:read')
  const canCoupons = useHasScope('coupons:read')
  const canFinancial = useHasScope('financial:read')
  const canTraffic = useHasScope('traffic:read')
  const canCrm = useHasScope('crm:read')
  const canQuotes = useHasScope('quotations:read')
  const canRfqs = useHasScope('business_rfqs:read')
  const canInventory = useHasScope('inventory:read')
  const canInvoices = useHasScope('invoices:read')
  const healthTotal = h.healthy + h.rising + h.high
  const shippingRecovery = cash.shippingCost > 0 ? Math.round((cash.shippingCharged / cash.shippingCost) * 100) : null

  return (
    <div className="space-y-3">
      <WidgetArea area="dashboard.growth" period={period} kind="blocks" cols={4} className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
        <Section title={t('dashboard.growth.acquisition')} action={<SectionLink href={canTraffic ? ap('/admin/traffic', host) : undefined} label={canTraffic ? t('dashboard.links.traffic') : undefined} />}>
          <div className="grid grid-cols-2 gap-2">
            <CompactStat
              label={t('dashboard.growth.sessions')}
              value={numStr(cv.sessions)}
              sub={t('dashboard.growth.prev', { value: numStr(cv.sessionsPrev) })}
              pct={delta(cv.sessions, cv.sessionsPrev)}
            />
            <CompactStat
              label={t('dashboard.growth.productViews')}
              value={numStr(cv.productViews)}
              sub={t('dashboard.growth.prev', { value: numStr(cv.productViewsPrev) })}
              pct={delta(cv.productViews, cv.productViewsPrev)}
            />
            <CompactStat
              label={t('dashboard.growth.signups')}
              value={numStr(e.signups)}
              sub={t('dashboard.growth.prev', { value: numStr(e.signupsPrev) })}
              pct={e.signupsPct}
              href={canCustomers ? ap('/admin/customers', host) : undefined}
            />
            <CompactStat
              label={t('dashboard.growth.paidOrders')}
              value={numStr(cv.paidOrders)}
              sub={t('dashboard.growth.prev', { value: numStr(cv.paidOrdersPrev) })}
              pct={delta(cv.paidOrders, cv.paidOrdersPrev)}
              href={ap('/admin/orders', host)}
            />
          </div>
          <div className="mt-3 pt-3 border-t border-border-default space-y-0.5">
            <MiniStat
              label={t('dashboard.growth.sessionToOrder')}
              value={pctStr(cv.rate, 2)}
              sub={cv.ratePrev != null ? t('dashboard.growth.prevRate', { value: pctStr(cv.ratePrev, 2) }) : undefined}
            />
            <MiniStat
              label={t('dashboard.growth.newVsReturning')}
              value={`${numStr(data.customerSplit.newCustomers)} / ${numStr(data.customerSplit.returningCustomers)}`}
              href={canCustomers ? ap('/admin/customers', host) : undefined}
            />
          </div>
        </Section>

        <Section title={t('dashboard.growth.promotions')} action={<SectionLink href={canCoupons ? ap('/admin/coupons', host) : undefined} label={canCoupons ? t('dashboard.links.coupons') : undefined} />}>
          <div className="space-y-0.5">
            <MiniStat
              label={t('dashboard.growth.discounts')}
              value={rs(p.discountTotal)}
              sub={p.discountPctOfRevenue != null ? t('dashboard.growth.ofGross', { percent: pctStr(p.discountPctOfRevenue) }) : undefined}
            />
            <MiniStat label={t('dashboard.growth.discountedOrders')} value={numStr(p.discountedOrders)} />
            <MiniStat
              label={t('dashboard.growth.redemptions')}
              value={numStr(p.couponUses)}
              sub={p.couponUses ? t('dashboard.growth.amountOff', { amount: rs(p.couponDiscount) }) : undefined}
              href={canCoupons ? ap('/admin/coupons', host) : undefined}
            />
          </div>
          {p.topCoupons.length > 0 && (
            <div className="mt-3 pt-3 border-t border-border-default">
              <RankedBars
                barClass="bg-pink-500"
                items={p.topCoupons.map(c => ({
                  name: c.code,
                  value: c.uses,
                  sub: t('dashboard.growth.couponUses', { count: c.uses, amount: rs(c.discount) }),
                }))}
              />
            </div>
          )}
        </Section>

        <Section title={t('dashboard.growth.carts')} action={<SectionLink href={canCustomers ? ap('/admin/customers', host) : undefined} label={canCustomers ? t('dashboard.links.customers') : undefined} />}>
          <div className="grid grid-cols-2 gap-2">
            <CompactStat label={t('dashboard.growth.activeCarts')} value={numStr(k.activeCarts)} sub={rsCompact(k.cartValue)} />
            <CompactStat
              label={t('dashboard.growth.abandoned')}
              value={numStr(k.abandonedCarts)}
              sub={t('dashboard.growth.idle', { amount: rsCompact(k.abandonedValue) })}
              tone={k.abandonedCarts ? 'text-amber-600 dark:text-amber-400' : undefined}
            />
          </div>
          <div className="mt-3 pt-3 border-t border-border-default space-y-0.5">
            <MiniStat label={t('dashboard.growth.savedForLater')} value={numStr(k.savedForLater)} sub={t('dashboard.growth.items')} />
            <MiniStat
              label={t('dashboard.growth.cartToOrder')}
              value={
                k.activeCarts + cv.paidOrders > 0
                  ? pctStr((cv.paidOrders / (k.activeCarts + cv.paidOrders)) * 100, 0)
                  : t('dashboard.growth.na')
              }
              sub={t('dashboard.growth.cartToOrderSub')}
            />
          </div>
        </Section>

        <Section title={t('dashboard.growth.health')} action={<SectionLink href={canCrm ? ap('/admin/crm', host) : undefined} label={canCrm ? t('dashboard.links.crm') : undefined} />}>
          {healthTotal === 0 ? (
            <p className="text-xs text-foreground-muted py-4 text-center">
              {t('dashboard.growth.healthPending')}
            </p>
          ) : (
            <DonutSplit
              size={120}
              centerValue={h.avgScore != null ? `${h.avgScore}` : String(healthTotal)}
              centerLabel={h.avgScore != null ? t('dashboard.growth.avgScore') : t('dashboard.growth.scored')}
              segments={[
                { label: t('dashboard.growth.healthy', { count: h.healthy }), value: h.healthy, color: 'rgb(16 185 129)' },
                { label: t('dashboard.growth.rising', { count: h.rising }), value: h.rising, color: 'rgb(245 158 11)' },
                { label: t('dashboard.growth.highRisk', { count: h.high }), value: h.high, color: 'rgb(239 68 68)' },
              ]}
            />
          )}
        </Section>
      </WidgetArea>

      <WidgetArea area="dashboard.growth.charts" period={period} kind="blocks" cols={3} className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <Section title={t('dashboard.growth.peakHours')} action={<SectionLink href={ap('/admin/orders', host)} label={t('dashboard.links.orders')} />}>
          <div className="space-y-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-foreground-muted mb-1.5">
                {t('dashboard.growth.ordersByHour')}
              </p>
              <HourBars counts={byHour} unit={t('dashboard.growth.ordersUnit')} />
            </div>
            <div className="pt-3 border-t border-border-default/70">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-foreground-muted mb-1.5">
                {t('dashboard.growth.trafficByHour')}
              </p>
              <HourBars counts={trafficByHour} tone="sky" unit={t('dashboard.growth.visitsUnit')} />
            </div>
          </div>
        </Section>

        <Section title={t('dashboard.growth.regions')}>
          <div className="space-y-0.5">
            {bySource.length === 0 && <p className="text-xs text-foreground-muted py-2">{t('dashboard.growth.noOrders')}</p>}
            {bySource.map(s => (
              <MiniStat key={s.source} label={sourceLabel(s.source)} value={numStr(s.orders)} sub={rs(s.revenue)} />
            ))}
          </div>
          {places.length > 0 && (
            <div className="mt-3 pt-3 border-t border-border-default">
              <p className="text-[11px] uppercase tracking-wide text-foreground-muted font-medium mb-2">
                {byTown ? tc('crm.geography.topCities') : t('dashboard.growth.topStates')}
              </p>
              <RankedBars
                barClass="bg-sky-500"
                items={places.map(s => ({
                  name: s.name,
                  value: s.orders,
                  sub: t('dashboard.growth.stateOrders', { count: s.orders, amount: rsCompact(s.revenue) }),
                }))}
              />
            </div>
          )}
        </Section>

        <Section title={canFinancial ? t('dashboard.growth.cash') : t('dashboard.growth.pipeline')} action={<SectionLink href={canFinancial ? ap('/admin/financial', host) : undefined} label={canFinancial ? t('dashboard.links.financial') : undefined} />}>
          <div className="space-y-0.5">
            {canFinancial && (
              <>
                {india && <MiniStat label={t('dashboard.growth.gst')} value={rs(cash.gstCollected)} href={ap('/admin/gst', host)} />}
                <MiniStat
                  label={t('dashboard.growth.shippingVsCost')}
                  value={`${rsCompact(cash.shippingCharged)} / ${rsCompact(cash.shippingCost)}`}
                  sub={shippingRecovery != null ? t('dashboard.growth.recovered', { percent: shippingRecovery }) : undefined}
                  tone={
                    shippingRecovery != null && shippingRecovery < 100
                      ? 'text-amber-600 dark:text-amber-400'
                      : undefined
                  }
                />
                {india && <MiniStat label={t('dashboard.growth.codFees')} value={rs(cash.codFees)} />}
                {canInvoices && (
                  <MiniStat
                    label={t('dashboard.growth.cashSales')}
                    value={numStr(cash.cashSales)}
                    sub={rs(cash.cashSalesValue)}
                    href={ap('/admin/cash-sale', host)}
                  />
                )}
                <MiniStat label={t('dashboard.growth.expenses')} value={rs(cash.expenses)} href={ap('/admin/financial', host)} />
                <MiniStat
                  label={t('dashboard.growth.overdueBills')}
                  value={numStr(a.overdueBills)}
                  sub={a.overdueBills ? rs(cash.overdueBillsAmount) : undefined}
                  tone={a.overdueBills ? 'text-red-500' : undefined}
                  href={ap('/admin/financial', host)}
                />
              </>
            )}
            {canQuotes && (
              <MiniStat
                label={t('dashboard.growth.openQuotes')}
                value={numStr(cash.openQuotes)}
                sub={cash.openQuotes ? rsCompact(cash.openQuotesValue) : undefined}
                href={ap('/admin/quotations', host)}
              />
            )}
            {canRfqs && (
              <MiniStat
                label={t('dashboard.growth.pendingRfqs')}
                value={numStr(a.pendingRfqs)}
                tone={a.pendingRfqs ? 'text-amber-600 dark:text-amber-400' : undefined}
                href={ap('/admin/business/rfqs', host)}
              />
            )}
            {canInventory && (
              <MiniStat
                label={t('dashboard.growth.openPos')}
                value={numStr(cash.openPos)}
                sub={cash.openPos ? rsCompact(cash.openPosValue) : undefined}
                href={ap('/admin/purchase-orders?tab=orders', host)}
              />
            )}
          </div>
        </Section>
      </WidgetArea>
    </div>
  )
}
