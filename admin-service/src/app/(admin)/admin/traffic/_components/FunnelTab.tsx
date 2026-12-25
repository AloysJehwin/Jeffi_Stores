'use client'

import { useTranslations } from 'next-intl'
import { Empty, Kpi, Section, pct, type Col } from '@/components/admin/channels/ui'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import type { FunnelBreakdownRow, FunnelData } from '@/lib/traffic/types'
import { ap } from '@/lib/shared/admin-path'
import { Note, PointChange, rateText, ratio, useChannelLabel, useValueLabel } from './shared'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import Ltr from '@/components/ui/Ltr'

const COLORS = ['#3b82f6', '#a855f7', '#f59e0b', '#f97316', '#22c55e', '#16a34a']

type Abandoned = FunnelData['abandoned']['rows'][number]

export default function FunnelTab({ data }: { data: FunnelData }) {
  const t = useTranslations('admin.marketing')
  const { count, money, when } = useStoreKpiFormats()
  const channelLabel = useChannelLabel()
  const valueLabel = useValueLabel()
  const first = data.steps[0]
  if (!first || first.count === 0) return <Empty msg={t('traffic.funnel.empty')} />
  const placed = data.steps.find(s => s.key === 'placed')
  const paid = data.steps.find(s => s.key === 'paid')

  const bdCols = (label: string, name: (key: string) => string): Col<FunnelBreakdownRow>[] => [
    { key: 'key', label, render: r => name(r.key), sort: r => name(r.key) },
    { key: 'sessions', label: t('traffic.columns.sessions'), num: true, sort: r => r.sessions, render: r => count(r.sessions) },
    { key: 'product', label: t('traffic.columns.product'), num: true, sort: r => r.product, render: r => rateText(r.product, r.sessions, 0) },
    { key: 'cart', label: t('traffic.columns.cart'), num: true, sort: r => r.cart, render: r => rateText(r.cart, r.sessions, 0) },
    { key: 'checkout', label: t('traffic.columns.checkout'), num: true, sort: r => r.checkout, render: r => rateText(r.checkout, r.sessions, 0) },
    { key: 'placed', label: t('traffic.columns.ordered'), num: true, sort: r => ratio(r.placed, r.sessions) ?? -1, render: r => rateText(r.placed, r.sessions, 2) },
    { key: 'paid', label: t('traffic.columns.paid'), num: true, sort: r => ratio(r.paid, r.sessions) ?? -1, render: r => rateText(r.paid, r.sessions, 2) },
  ]
  const cartCols: Col<Abandoned>[] = [
    {
      key: 'who',
      wrap: true,
      label: t('traffic.columns.customer'),
      render: r => (
        <a href={ap(`/admin/customers/${r.userId}`)} className="hover:text-accent-600">
          {r.name || r.email || r.userId.slice(0, 8)}
          {r.name && r.email ? <span className="block text-xs text-foreground-muted"><Ltr>{r.email}</Ltr></span> : null}
        </a>
      ),
    },
    { key: 'items', label: t('traffic.columns.items'), num: true, sort: r => r.items, render: r => count(r.items) },
    { key: 'value', label: t('traffic.columns.value'), num: true, sort: r => r.value, render: r => money(r.value) },
    { key: 'last', label: t('traffic.columns.lastAdded'), sort: r => r.lastAdded, render: r => when(r.lastAdded) },
  ]

  return (
    <div className="space-y-5 max-md:space-y-4">
      <WidgetArea area="traffic.funnel.kpis">
        <Kpi label={t('traffic.columns.sessions')} value={count(first.count)} />
        <Kpi label={t('traffic.columns.ordered')} value={pct(placed?.overallRate, 2)} sub={t('traffic.funnel.sessionsCount', { count: count(placed?.count) })} highlight />
        <Kpi label={t('traffic.columns.paid')} value={pct(paid?.overallRate, 2)} sub={t('traffic.funnel.sessionsCount', { count: count(paid?.count) })} />
        <Kpi label={t('traffic.kpi.paymentsStarted')} value={count(data.paymentIntents.started)} sub={t('traffic.funnel.completedOnline', { count: count(data.paymentIntents.committed) })} />
        <Kpi label={t('traffic.sections.abandonedCarts')} value={count(data.abandoned.carts)} sub={t('traffic.funnel.itemsCount', { count: count(data.abandoned.items) })} />
        <Kpi label={t('traffic.kpi.abandonedValue')} value={money(data.abandoned.value)} />
      </WidgetArea>

      <WidgetArea area="traffic.funnel.chart" kind="blocks" cols={1}>
      <Section title={t('traffic.sections.funnel')}>
        <div className="space-y-1">
          {data.steps.map((s, i) => (
            <div key={s.key}>
              {i > 0 && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-1.5 ps-5 text-xs">
                  {s.dropOff > 0 ? (
                    <span className="text-red-500 font-medium">
                      {t('traffic.funnel.dropped', { count: count(s.dropOff), share: pct(s.stepRate == null ? null : 1 - s.stepRate, 0) })}
                    </span>
                  ) : (
                    <span className="text-green-600 dark:text-green-400 font-medium">{t('traffic.funnel.noDrop')}</span>
                  )}
                  <span className="text-foreground-muted">
                    {t('traffic.funnel.stepRate', { step: pct(s.stepRate, 1), before: pct(s.prevStepRate, 1) })}
                  </span>
                  <PointChange cur={s.stepRate} prev={s.prevStepRate} />
                </div>
              )}
              <div className="rounded-lg border border-border-default overflow-hidden">
                <div className="flex flex-wrap items-center gap-3 px-4 py-3 bg-surface-secondary/50">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: COLORS[i] }} />
                  <span className="text-sm font-semibold text-foreground flex-1 min-w-[140px]">{t.has(`traffic.steps.${s.key}`) ? t(`traffic.steps.${s.key}`) : s.label}</span>
                  <span className="text-sm text-foreground-secondary tabular-nums">{count(s.count)}</span>
                  <span className="text-xs text-foreground-muted tabular-nums">{t('traffic.funnel.before', { count: count(s.prevCount) })}</span>
                  <span className="font-bold text-foreground w-16 text-end tabular-nums">{pct(s.overallRate, 1)}</span>
                </div>
                <div className="px-4 py-2">
                  <div className="h-2.5 bg-surface-secondary rounded-full overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${(s.overallRate ?? 0) * 100}%`, backgroundColor: COLORS[i] }} />
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
        <div className="mt-3">
          <Note>
            {/* i18n-keys: admin.marketing.traffic.steps.* */}
            {t('traffic.funnel.note')}
          </Note>
        </div>
      </Section>
      </WidgetArea>

      <WidgetArea area="traffic.funnel.split" kind="blocks" cols={2} className="grid grid-cols-1 xl:grid-cols-2 gap-5 max-md:gap-4">
        <Section title={t('traffic.sections.byDevice')}>
          <Table rows={data.byDevice} cols={bdCols(t('traffic.columns.device'), valueLabel)} rowKey={r => r.key} empty={t('traffic.funnel.noSessions')} />
        </Section>
        <Section title={t('traffic.sections.byChannel')}>
          <Table rows={data.byChannel} cols={bdCols(t('traffic.columns.channel'), key => channelLabel(key))} rowKey={r => r.key} empty={t('traffic.funnel.noSessions')} />
        </Section>
      </WidgetArea>

      <Section title={t('traffic.sections.abandonedCarts')}>
        <Table rows={data.abandoned.rows} cols={cartCols} rowKey={r => r.userId} empty={t('traffic.funnel.noAbandoned')} />
        <div className="mt-2">
          <Note>
            {t('traffic.funnel.abandonedNote')}
          </Note>
        </div>
      </Section>
    </div>
  )
}
