'use client'

import { useTranslations } from 'next-intl'
import { Card, CardTable, ErrorState, Kpi, TrendChart, count, type Col } from '@/components/admin/kit'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import type { Counts, Insights } from '@controller/lib/ecom-campaigns/insights'
import { BroughtFigures, BroughtSteps } from './Brought'
import { API, rate, reasonText, useLoad } from './shared'

type ByChannel = Insights['byChannel'][number]
type ByStep = Insights['bySteps'][number]

export default function InsightsPanel({ id, refresh, coupon }: { id: string; refresh: number; coupon?: boolean }) {
  const t = useTranslations('controller.marketing')
  const { data, error } = useLoad<{ insights: Insights }>(`${API}/${id}/insights?r=${refresh}`)
  if (error) return <ErrorState body={error} />
  const i = data?.insights
  const tot: Counts & { tests: number } = i?.totals ?? { sent: 0, failed: 0, skipped: 0, suppressed: 0, sending: 0, messages: 0, delivered: 0, opened: 0, clicked: 0, unsubscribed: 0, bounced: 0, complained: 0, tests: 0 }
  const common = (label: (r: any) => string): Col<any>[] => [
    { key: 'what', label: '', render: label },
    { key: 'sent', label: t('campaigns.insights.sent'), render: (r: Counts) => count(r.sent), num: true },
    { key: 'failed', label: t('campaigns.insights.failed'), render: (r: Counts) => count(r.failed), num: true },
    { key: 'skipped', label: t('campaigns.insights.skipped'), render: (r: Counts) => count(r.skipped + r.suppressed), num: true, hideUnder: 'sm' },
    { key: 'delivered', label: t('campaigns.insights.delivered'), render: (r: Counts) => rate(r.delivered, r.messages), num: true, hideUnder: 'sm' },
    { key: 'open', label: t('campaigns.insights.openRate'), render: (r: Counts & { channel?: string }) => (r.channel === 'sms' ? '-' : rate(r.opened, r.sent)), num: true },
    { key: 'click', label: t('campaigns.insights.clickRate'), render: (r: Counts) => rate(r.clicked, r.sent), num: true },
  ]
  return (
    <div className="space-y-4">
      <WidgetArea area="console.marketing.campaigns.insights.kpis">
        <Kpi key="sent" label={t('campaigns.insights.sent')} value={count(tot.sent)} sub={tot.sending ? t('campaigns.insights.inFlight', { n: tot.sending }) : undefined} />
        {tot.messages > 0 && <Kpi key="delivered" label={t('campaigns.insights.delivered')} value={rate(tot.delivered, tot.messages)} sub={t('campaigns.insights.ofMessages', { n: tot.messages })} />}
        <Kpi key="open_rate" label={t('campaigns.insights.openRate')} value={rate(tot.opened, tot.sent)} sub={t('campaigns.insights.opens', { n: tot.opened })} />
        <Kpi key="click_rate" label={t('campaigns.insights.clickRate')} value={rate(tot.clicked, tot.sent)} sub={t('campaigns.insights.clicks', { n: tot.clicked })} />
        <Kpi key="failed" label={t('campaigns.insights.failed')} value={count(tot.failed)} sub={t('campaigns.insights.skippedN', { n: tot.skipped + tot.suppressed })} />
        <Kpi key="returned" label={t('campaigns.insights.returned')} value={count(tot.bounced)} sub={t('campaigns.insights.reported', { n: tot.complained })} />
        <Kpi key="unsubscribed" label={t('campaigns.insights.unsubscribed')} value={count(tot.unsubscribed)} sub={rate(tot.unsubscribed, tot.sent)} />
      </WidgetArea>
      <BroughtFigures brought={i?.brought ?? null} coupon={coupon} />
      <WidgetArea area="console.marketing.campaigns.insights.daily" kind="blocks" cols={1}>
        <Card key="daily" title={t('campaigns.insights.daily')} hint={t('campaigns.insights.dailyHint')}>
          <TrendChart
            ariaLabel={t('campaigns.insights.daily')}
            points={(i?.daily ?? []).map(d => ({ label: d.day, sent: d.sent, opened: d.opened, clicked: d.clicked }))}
            bucket="day"
            series={[
              { key: 'sent', label: t('campaigns.insights.sent'), color: 'rgb(59 130 246)', kind: 'bar', axis: 'count', on: true },
              { key: 'opened', label: t('campaigns.insights.opened'), color: 'rgb(16 185 129)', kind: 'line', axis: 'count', on: true },
              { key: 'clicked', label: t('campaigns.insights.clicked'), color: 'rgb(224 123 63)', kind: 'line', axis: 'count', on: true },
            ]}
          />
        </Card>
      </WidgetArea>
      <WidgetArea area="console.marketing.campaigns.insights.split" kind="blocks" cols={2} className="grid gap-4 lg:grid-cols-2">
        <Card key="by_channel" title={t('campaigns.insights.byChannel')} hint={tot.messages > 0 ? t('campaigns.insights.readHint') : undefined} flush>
          <CardTable<ByChannel> rows={i?.byChannel ?? []} cols={common(r => t(`campaigns.channels.${r.channel}`))} rowKey={r => r.channel} empty={t('campaigns.insights.none')} />
        </Card>
        <Card key="by_step" title={t('campaigns.insights.bySteps')} flush>
          <CardTable<ByStep> rows={i?.bySteps ?? []} cols={common(r => t('campaigns.step.title', { n: r.step + 1 }))} rowKey={r => String(r.step)} empty={t('campaigns.insights.none')} />
        </Card>
      </WidgetArea>
      {(i?.bySteps.length ?? 0) > 1 && !!i?.broughtBySteps.length && (
        <WidgetArea area="console.marketing.campaigns.insights.brought_steps" kind="blocks" cols={1}>
          <Card key="brought_by_step" title={t('campaigns.brought.bySteps')} flush>
            <BroughtSteps rows={i.broughtBySteps} coupon={coupon} />
          </Card>
        </WidgetArea>
      )}
      {!!i?.reasons.length && (
        <WidgetArea area="console.marketing.campaigns.insights.reasons" kind="blocks" cols={1}>
          <Card key="reasons" title={t('campaigns.insights.reasons')}>
            <ul className="space-y-1 text-sm">
              {i.reasons.map(r => (
                <li key={r.reason} className="flex justify-between gap-3">
                  <span className="text-foreground [overflow-wrap:anywhere]">{reasonText(t, r.reason)}</span>
                  <span className="tabular-nums text-foreground-muted">{count(r.n)}</span>
                </li>
              ))}
            </ul>
          </Card>
        </WidgetArea>
      )}
      {tot.tests > 0 && <p className="text-xs text-foreground-muted">{t('campaigns.insights.tests', { n: tot.tests })}</p>}
    </div>
  )
}
