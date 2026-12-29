'use client'

import { useTranslations } from 'next-intl'
import { count, pct } from '@/components/admin/kit/core'
import { GroupLabel } from '@/components/admin/kit/stats'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { delta, ratio } from '@/lib/overview/period'
import type { WorkflowKpis } from '@controller/lib/outreach/kpis/workflow'
import type { AreaOf } from './areas'
import { MetricKpi, useMetricName } from './MetricInfo'
import { rupees } from './format'

/** What one workflow's contacts went on to do in the period, against the one before, and what a paying one cost. */
export default function ResultKpis({ kpis, area }: { kpis: Pick<WorkflowKpis, 'profile' | 'results' | 'previousResults'>; area: AreaOf }) {
  const t = useTranslations('controller.workflows.kpis')
  const name = useMetricName()
  const { profile, results: r, previousResults: p } = kpis
  const previews = profile.showcase || r.previews > 0 || p.previews > 0
  const opens = r.previewOpens
  const spent =
    r.costPaise > 0
      ? r.costPerClaimPaise != null
        ? t('sub.spentPerClaim', { value: rupees(r.costPaise), per: rupees(r.costPerClaimPaise) })
        : t('sub.totalCost', { value: rupees(r.costPaise) })
      : profile.calls
        ? undefined
        : t('sub.noCost')
  return (
    <section className="space-y-2">
      <GroupLabel title={t('sections.results')} hint={t('sections.resultsHint')} />
      <WidgetArea area={area('results')}>
        {previews && <MetricKpi key="previews" id="previewsBuilt" label={name('previewsBuilt')} value={count(r.previews)} delta={delta(r.previews, p.previews)} />}
        {previews && (
          <MetricKpi
            key="preview_opens"
            id="previewOpens"
            label={name('previewOpens')}
            value={opens == null ? '-' : count(opens)}
            delta={opens == null ? null : delta(opens, p.previewOpens)}
            sub={opens == null ? t('sub.notRecordedYet') : r.previews ? t('sub.ofPreviews', { rate: pct(ratio(opens, r.previews)) }) : undefined}
          />
        )}
        <MetricKpi
          key="claimed"
          id="claimed"
          label={name('claimed')}
          value={count(r.claimed)}
          delta={delta(r.claimed, p.claimed)}
          sub={r.transferred ? t('sub.transferred', { count: r.transferred }) : undefined}
        />
        <MetricKpi
          key="paid"
          id="paid"
          label={name('paid')}
          value={count(r.paid)}
          delta={delta(r.paid, p.paid)}
          sub={r.claimed ? t('sub.ofClaimed', { rate: pct(ratio(r.paid, r.claimed)) }) : undefined}
          highlight
        />
        <MetricKpi key="cost_per_paid" id="costPerPaid" label={name('costPerPaid')} value={rupees(r.costPerPaidPaise)} delta={delta(r.costPerPaidPaise, p.costPerPaidPaise)} invert sub={spent} />
      </WidgetArea>
    </section>
  )
}
