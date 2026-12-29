'use client'

import { useTranslations } from 'next-intl'
import { ChartCard, DonutSplit, TrendLines } from '@/components/admin/kit/charts'
import { count, pct } from '@/components/admin/kit/core'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import type { KpiReport } from '@controller/lib/outreach/kpis/report'
import { TAB_AREAS, type AreaOf } from './areas'

const MIX_COLORS: Record<string, string> = {
  accepted: 'rgb(16 185 129)',
  callLater: 'rgb(59 130 246)',
  declined: 'rgb(239 68 68)',
  undecided: 'rgb(234 179 8)',
  wrongNumber: 'rgb(148 163 184)',
  custom: 'rgb(168 85 247)',
  none: 'rgb(203 213 225)',
}

// i18n-keys: controller.workflows.kpis.funnel.*, controller.workflows.kpis.mix.*
/** The call funnel, how answered calls ended, and calls over the period. */
export default function CallCharts({ report, area = TAB_AREAS }: { report: Pick<KpiReport, 'funnel' | 'mix' | 'trend' | 'bucket'>; area?: AreaOf }) {
  const t = useTranslations('controller.workflows.kpis')
  const first = report.funnel[0]?.count ?? 0
  const answered = report.mix.reduce((s, m) => s + m.count, 0)
  const custom = report.mix.find(m => m.key === 'custom')?.codes ?? []
  const points = (k: 'calls' | 'answered' | 'nextStep' | 'putOff') => report.trend.map(r => r[k])
  return (
    <WidgetArea area={area('charts')} kind="blocks" cols={2} className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <ChartCard key="funnel" title={t('funnel.title')} hint={t('funnel.hint')}>
        <ol className="space-y-2.5">
          {report.funnel.map(s => (
            <li key={s.key} className="text-xs">
              <div className="flex flex-wrap justify-between gap-x-2">
                <span className="text-foreground">{t(`funnel.${s.key}`)}</span>
                <span className="tabular-nums text-foreground-muted">
                  {count(s.count)}
                  {s.ofPrevious != null && ` · ${t('funnel.ofPrevious', { rate: pct(s.ofPrevious) })}`}
                </span>
              </div>
              <div className="mt-1 h-2 rounded-full bg-surface-secondary">
                <div className="h-full rounded-full bg-accent-500" style={{ width: `${first && s.count ? Math.max(2, (s.count / first) * 100) : 0}%` }} />
              </div>
            </li>
          ))}
        </ol>
      </ChartCard>
      <ChartCard key="mix" title={t('mix.title')} hint={t('mix.hint')}>
        {report.mix.length ? (
          <div className="space-y-3">
            <DonutSplit segments={report.mix.map(m => ({ label: t(`mix.${m.key}`), value: m.count, color: MIX_COLORS[m.key] }))} centerValue={count(answered)} centerLabel={t('mix.total')} />
            {custom.length > 0 && (
              <ul className="flex flex-wrap gap-1.5 text-xs">
                {custom.map(c => (
                  <li key={c.code} className="rounded-full border border-border-default px-2 py-0.5 text-foreground-muted">
                    {c.code.replace(/_/g, ' ')} <span className="tabular-nums text-foreground">{count(c.count)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <p className="py-8 text-center text-xs text-foreground-muted">{t('groups.empty')}</p>
        )}
      </ChartCard>
      <div key="trend" className="lg:col-span-2">
        <ChartCard title={t('trend.title')} hint={t('trend.hint')}>
          <TrendLines
            months={report.trend.map(r => r.bucket)}
            granularity={report.bucket}
            unit="count"
            ariaLabel={t('trend.aria')}
            lines={[
              { key: 'calls', label: t('trend.calls'), color: 'rgb(59 130 246)', points: points('calls') },
              { key: 'answered', label: t('trend.answered'), color: 'rgb(16 185 129)', points: points('answered') },
              { key: 'nextStep', label: t('trend.nextStep'), color: 'rgb(168 85 247)', points: points('nextStep') },
              { key: 'putOff', label: t('trend.putOff'), color: 'rgb(239 68 68)', points: points('putOff') },
            ]}
          />
        </ChartCard>
      </div>
    </WidgetArea>
  )
}
