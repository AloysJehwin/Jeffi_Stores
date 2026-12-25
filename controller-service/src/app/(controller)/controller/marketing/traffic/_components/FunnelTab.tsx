'use client'

import { useTranslations } from 'next-intl'
import { Empty, Kpi, Section, Table, change, count, pct, type Col } from '@/components/admin/channels/ui'
import { chartColor } from '@/components/admin/traffic/charts'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import type { EcomFunnel, EcomFunnelRow } from '@controller/lib/marketing/ecom-traffic/types'
import { Note, PointChange, rateText, ratio, serverLabel } from './shared'

const COLORS = [chartColor(1), chartColor(3), chartColor(7), chartColor(4), chartColor(2)]
const STEPS = ['sessions', 'signup', 'applied', 'checkout', 'paid']

export default function FunnelTab({ data }: { data: EcomFunnel }) {
  const t = useTranslations('controller.marketing')
  const first = data.steps[0]
  if (!first || first.count === 0) return <Empty msg={t('traffic.funnel.empty')} />
  const step = (key: string) => data.steps.find(s => s.key === key)
  const signup = step('signup')
  const paid = step('paid')
  const checkout = step('checkout')

  const visits = t('traffic.cols.visits')
  const noVisits = t('traffic.funnel.noVisits')
  const visitsCount = (n: number | undefined) => t('traffic.funnel.visitsCount', { count: count(n) })

  const bdCols = (label: string): Col<EcomFunnelRow>[] => [
    { key: 'key', label, render: r => serverLabel(t, r.key), sort: r => serverLabel(t, r.key) },
    { key: 'sessions', label: visits, num: true, sort: r => r.sessions, render: r => count(r.sessions) },
    { key: 'signup', label: t('traffic.funnel.cols.signedUp'), num: true, sort: r => ratio(r.signup, r.sessions) ?? -1, render: r => rateText(r.signup, r.sessions, 1) },
    { key: 'applied', label: t('traffic.funnel.cols.applied'), num: true, sort: r => ratio(r.applied, r.sessions) ?? -1, render: r => rateText(r.applied, r.sessions, 1) },
    { key: 'checkout', label: t('traffic.funnel.cols.checkout'), num: true, sort: r => ratio(r.checkout, r.sessions) ?? -1, render: r => rateText(r.checkout, r.sessions, 1) },
    { key: 'paid', label: t('traffic.funnel.cols.paid'), num: true, sort: r => ratio(r.paid, r.sessions) ?? -1, render: r => rateText(r.paid, r.sessions, 1) },
  ]

  return (
    <div className="space-y-5 max-md:space-y-4">
      <WidgetArea area="console.marketing.traffic.funnel.kpis">
        <Kpi key="visits" label={visits} value={count(first.count)} delta={change(first.count, first.prevCount)} />
        <Kpi key="signed_up" label={t('traffic.funnel.signedUp')} value={pct(signup?.overallRate, 1)} sub={visitsCount(signup?.count)} delta={change(signup?.count ?? 0, signup?.prevCount ?? 0)} highlight />
        <Kpi key="started_checkout" label={t('traffic.funnel.startedCheckout')} value={pct(checkout?.overallRate, 1)} sub={visitsCount(checkout?.count)} />
        <Kpi key="paid" label={t('traffic.funnel.paid')} value={pct(paid?.overallRate, 1)} sub={visitsCount(paid?.count)} delta={change(paid?.count ?? 0, paid?.prevCount ?? 0)} />
        <Kpi key="left_checkout" label={t('traffic.funnel.leftCheckout')} value={count(data.abandoned)} sub={checkout?.count ? t('traffic.funnel.ofStarted', { share: rateText(data.abandoned, checkout.count, 0) }) : t('traffic.funnel.startedNotPaid')} />
      </WidgetArea>

      <WidgetArea area="console.marketing.traffic.funnel.chart" kind="blocks" cols={1}>
        <Section key="signup_funnel" title={t('traffic.funnel.signupFunnel')}>
          <div className="space-y-1">
            {data.steps.map((s, i) => (
              <div key={s.key}>
                {i > 0 && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-1.5 ps-5 text-xs">
                    {s.dropOff > 0 ? (
                      <span className="font-medium text-red-500">{t('traffic.funnel.dropped', { count: count(s.dropOff), share: pct(s.stepRate == null ? null : 1 - s.stepRate, 0) })}</span>
                    ) : (
                      <span className="font-medium text-green-600 dark:text-green-400">{t('traffic.funnel.noDrop')}</span>
                    )}
                    <span className="text-foreground-muted">{t('traffic.funnel.stepBefore', { step: pct(s.stepRate, 1), before: pct(s.prevStepRate, 1) })}</span>
                    <PointChange cur={s.stepRate} prev={s.prevStepRate} />
                  </div>
                )}
                <div className="rounded-lg border border-border-default overflow-hidden">
                  <div className="flex flex-wrap items-center gap-3 px-4 py-3 bg-surface-secondary">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: COLORS[i] }} />
                    {/* i18n-keys: controller.marketing.traffic.funnel.steps.* */}
                    <span className="text-sm font-semibold text-foreground flex-1 min-w-[140px]">{STEPS.includes(s.key) ? t(`traffic.funnel.steps.${s.key}`) : s.label}</span>
                    <span className="text-sm text-foreground-secondary tabular-nums">{count(s.count)}</span>
                    <span className="text-xs text-foreground-muted tabular-nums">{t('traffic.funnel.before', { count: count(s.prevCount) })}</span>
                    <span className="font-bold text-foreground w-16 text-end tabular-nums">{pct(s.overallRate, 1)}</span>
                  </div>
                  <div className="px-4 py-2">
                    <div className="h-2.5 rounded-full bg-surface-secondary">
                      <div className="h-full rounded-full" style={{ width: `${(s.overallRate ?? 0) * 100}%`, backgroundColor: COLORS[i] }} />
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-3">
            <Note>{t('traffic.funnel.note')}</Note>
          </div>
        </Section>
      </WidgetArea>

      <WidgetArea area="console.marketing.traffic.funnel.split" kind="blocks" cols={2} className="grid grid-cols-1 xl:grid-cols-2 gap-5 max-md:gap-4">
        <Section key="by_device" title={t('traffic.byDevice')}>
          <Table rows={data.byDevice} cols={bdCols(t('traffic.cols.device'))} rowKey={r => r.key} empty={noVisits} />
        </Section>
        <Section key="by_channel" title={t('traffic.byChannel')}>
          <Table rows={data.byChannel} cols={bdCols(t('traffic.cols.channel'))} rowKey={r => r.key} empty={noVisits} />
        </Section>
      </WidgetArea>
    </div>
  )
}
