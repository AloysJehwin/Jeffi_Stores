'use client'

import { CardTable, Kpi, count, money, type Col } from '@/components/admin/kit'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import type { Brought, Outcome, Split } from '@controller/lib/ecom-campaigns/outcomes'
import { OUTCOME_DAYS } from '@controller/lib/ecom-campaigns/types'
import { useT, type T } from './shared'

// What messages brought: people after a click counted apart from people after the message alone.

// i18n-keys: controller.marketing.campaigns.brought.*

export const total = (s?: Split) => (s ? s.click + s.sent : null)

/** A figure with how much of it came after a click under it. */
export function BroughtCell({ s, format = count, t }: { s?: Split; format?: (n: number | null) => string; t: T }) {
  return (
    <>
      {format(total(s))}
      {!!s?.click && <span className="block text-xs text-foreground-muted">{t('campaigns.brought.afterClick', { n: format(s.click) })}</span>}
    </>
  )
}

/** The whole of it as figures; `coupon`: a step carries one. */
export function BroughtFigures({ brought, coupon }: { brought: Brought | null; coupon?: boolean }) {
  const t = useT()
  const figure = (key: Outcome | 'monthly', format: (n: number | null) => string = count) => {
    const s = brought?.[key]
    return { label: t(`campaigns.brought.${key}`), value: format(total(s)), sub: total(s) ? t('campaigns.brought.split', { click: format(s!.click), sent: format(s!.sent) }) : undefined }
  }
  return (
    <section className="space-y-2">
      <div>
        <h2 className="text-sm font-semibold text-foreground">{t('campaigns.brought.title')}</h2>
        <p className="text-xs text-foreground-muted">{t('campaigns.brought.hint', { days: OUTCOME_DAYS })}</p>
      </div>
      <WidgetArea area="console.marketing.campaigns.brought">
        <Kpi key="signed_up" {...figure('signed_up')} />
        <Kpi key="started" {...figure('started')} />
        <Kpi key="paid" {...figure('paid')} />
        <Kpi key="monthly" {...figure('monthly', money)} />
        <Kpi key="back" {...figure('back')} />
        {coupon && <Kpi key="took" {...figure('took')} />}
        {coupon && <Kpi key="used" {...figure('used')} />}
      </WidgetArea>
    </section>
  )
}

type ByStep = { step: number; brought: Brought }

export function BroughtSteps({ rows, coupon }: { rows: ByStep[]; coupon?: boolean }) {
  const t = useT()
  const col = (key: Outcome | 'monthly', format: (n: number | null) => string = count): Col<ByStep> => ({
    key, label: t(`campaigns.brought.${key}`), num: true, render: r => <BroughtCell s={r.brought[key]} format={format} t={t} />, sort: r => total(r.brought[key]) ?? 0,
  })
  const cols: Col<ByStep>[] = [
    { key: 'step', label: t('campaigns.recipients.step'), render: r => t('campaigns.step.title', { n: r.step + 1 }) },
    col('signed_up'), col('started'), col('paid'), col('monthly', money), col('back'),
    ...(coupon ? [col('took'), col('used')] : []),
  ]
  return <CardTable rows={rows} cols={cols} rowKey={r => String(r.step)} empty={t('campaigns.brought.none')} />
}
