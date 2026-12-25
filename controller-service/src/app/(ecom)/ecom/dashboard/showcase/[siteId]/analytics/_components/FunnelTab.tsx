'use client'

import { useTranslations } from 'next-intl'
import { Empty, Kpi, Section, Table, change, count, pct, type Col } from '@/components/admin/channels/ui'
import { chartColor } from '@/components/admin/traffic/charts'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { Fill, GrowHBars } from './charts'
import type { ShowcaseFunnel, ShowcaseFunnelRow } from '@/lib/traffic/showcase-types'
import { Note, PointChange, rateText, ratio, serverLabel, targetLabel } from './shared'

const COLORS = [chartColor(1), chartColor(3), chartColor(7), chartColor(4), chartColor(2)]
const STEPS = ['sessions', 'engaged', 'formStarted', 'formSubmitted', 'lead']

export default function FunnelTab({ data }: { data: ShowcaseFunnel }) {
  const t = useTranslations('controller.ecom')
  const first = data.steps[0]
  if (!first || first.count === 0) return <Empty msg={t('showcase.analytics.funnel.empty')} />
  const lead = data.steps.find(s => s.key === 'lead')
  const started = data.steps.find(s => s.key === 'formStarted')

  const visits = t('showcase.analytics.cols.visits')
  const noVisits = t('showcase.analytics.funnel.noVisits')
  const visitsCount = (n: number | undefined) => t('showcase.analytics.funnel.visitsCount', { count: count(n) })

  const bdCols = (label: string): Col<ShowcaseFunnelRow>[] => [
    { key: 'key', label, render: r => serverLabel(t, r.key), sort: r => serverLabel(t, r.key) },
    { key: 'sessions', label: visits, num: true, sort: r => r.sessions, render: r => count(r.sessions) },
    { key: 'engaged', label: t('showcase.analytics.cols.engaged'), num: true, sort: r => ratio(r.engaged, r.sessions) ?? -1, render: r => rateText(r.engaged, r.sessions, 0) },
    { key: 'contact', label: t('showcase.analytics.funnel.cols.tappedContact'), num: true, sort: r => ratio(r.contact, r.sessions) ?? -1, render: r => rateText(r.contact, r.sessions, 1) },
    { key: 'formStarted', label: t('showcase.analytics.funnel.cols.startedForm'), num: true, sort: r => ratio(r.formStarted, r.sessions) ?? -1, render: r => rateText(r.formStarted, r.sessions, 1) },
    { key: 'formSubmitted', label: t('showcase.analytics.funnel.cols.sentForm'), num: true, sort: r => ratio(r.formSubmitted, r.sessions) ?? -1, render: r => rateText(r.formSubmitted, r.sessions, 1) },
    { key: 'lead', label: t('showcase.analytics.funnel.cols.enquired'), num: true, sort: r => ratio(r.lead, r.sessions) ?? -1, render: r => rateText(r.lead, r.sessions, 1) },
  ]

  return (
    <div className="space-y-5 max-md:space-y-4">
      <WidgetArea area="portal.showcase.analytics.funnel.kpis">
        <Kpi key="visits" label={visits} value={count(first.count)} delta={change(first.count, first.prevCount)} />
        <Kpi key="sent_enquiry" label={t('showcase.analytics.funnel.sentEnquiry')} value={pct(lead?.overallRate, 1)} sub={visitsCount(lead?.count)} highlight />
        <Kpi key="tapped_to_contact" label={t('showcase.analytics.funnel.tappedToContact')} value={rateText(data.contact.sessions, first.count, 1)} sub={visitsCount(data.contact.sessions)} delta={change(data.contact.sessions, data.contact.prevSessions)} />
        <Kpi key="started_form" label={t('showcase.analytics.funnel.startedTheForm')} value={pct(started?.overallRate, 1)} sub={visitsCount(started?.count)} />
        <Kpi key="left_form" label={t('showcase.analytics.funnel.leftForm')} value={count(data.abandoned)} sub={started?.count ? t('showcase.analytics.funnel.ofStarted', { share: rateText(data.abandoned, started.count, 0) }) : t('showcase.analytics.funnel.startedNotSent')} />
      </WidgetArea>

      <WidgetArea area="portal.showcase.analytics.funnel.chart" kind="blocks" cols={1} outside className="space-y-5 max-md:space-y-4">
        <Section key="form_funnel" title={t('showcase.analytics.funnel.formFunnel')}>
          <div className="space-y-1">
            {data.steps.map((s, i) => (
              <div key={s.key}>
                {i > 0 && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-1.5 ps-5 text-xs">
                    {s.dropOff > 0 ? (
                      <span className="org-burgundy-text font-medium">
                        {t('showcase.analytics.funnel.dropped', { count: count(s.dropOff), share: pct(s.stepRate == null ? null : 1 - s.stepRate, 0) })}
                      </span>
                    ) : (
                      <span className="org-sage-text font-medium">{t('showcase.analytics.funnel.noDrop')}</span>
                    )}
                    <span className="text-foreground-muted">
                      {t('showcase.analytics.funnel.stepBefore', { step: pct(s.stepRate, 1), before: pct(s.prevStepRate, 1) })}
                    </span>
                    <PointChange cur={s.stepRate} prev={s.prevStepRate} />
                  </div>
                )}
                <div className="rounded-lg border border-border-default overflow-hidden">
                  <div className="flex flex-wrap items-center gap-3 px-4 py-3 org-sand">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: COLORS[i] }} />
                    {/* i18n-keys: controller.ecom.showcase.analytics.funnel.steps.* */}
                    <span className="text-sm font-semibold text-foreground flex-1 min-w-[140px]">{STEPS.includes(s.key) ? t(`showcase.analytics.funnel.steps.${s.key}`) : s.label}</span>
                    <span className="text-sm text-foreground-secondary tabular-nums">{count(s.count)}</span>
                    <span className="text-xs text-foreground-muted tabular-nums">{t('showcase.analytics.funnel.before', { count: count(s.prevCount) })}</span>
                    <span className="font-bold text-foreground w-16 text-end tabular-nums">{pct(s.overallRate, 1)}</span>
                  </div>
                  <div className="px-4 py-2">
                    <Fill share={(s.overallRate ?? 0) * 100} color={COLORS[i]} className="h-2.5" />
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-3">
            <Note>{t('showcase.analytics.funnel.note')}</Note>
          </div>
        </Section>

        <Section key="direct_taps" title={t('showcase.analytics.funnel.directTaps')}>
          <GrowHBars
            empty={t('showcase.analytics.funnel.noDirectTaps')}
            color={chartColor(1)}
            rows={data.contact.byTarget.map(k => ({ key: k.target, label: targetLabel(t, k.target), value: k.sessions, right: t('showcase.analytics.funnel.visitsTaps', { visits: count(k.sessions), taps: count(k.clicks) }) }))}
          />
        </Section>
      </WidgetArea>

      <WidgetArea area="portal.showcase.analytics.funnel.split" kind="blocks" cols={2} className="grid grid-cols-1 xl:grid-cols-2 gap-5 max-md:gap-4">
        <Section key="by_device" title={t('showcase.analytics.byDevice')}>
          <Table rows={data.byDevice} cols={bdCols(t('showcase.analytics.cols.device'))} rowKey={r => r.key} empty={noVisits} />
        </Section>
        <Section key="by_channel" title={t('showcase.analytics.byChannel')}>
          <Table rows={data.byChannel} cols={bdCols(t('showcase.analytics.cols.channel'))} rowKey={r => r.key} empty={noVisits} />
        </Section>
      </WidgetArea>
    </div>
  )
}
