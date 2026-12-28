'use client'

import { useTranslations } from 'next-intl'
import { count, pct } from '@/components/admin/kit/core'
import { GroupLabel } from '@/components/admin/kit/stats'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { delta } from '@/lib/overview/period'
import type { RunKpis as Runs } from '@controller/lib/outreach/kpis/formulas'
import { TAB_AREAS, type AreaOf } from './areas'
import { MetricKpi, useMetricName } from './MetricInfo'
import { useDuration } from './format'

/** Runs, success rate, step failure rate and median run time from the daily stats; a note when the filters split them or ask for test runs, which they leave out. */
export default function RunKpis({ runs, previous, tests = false, area = TAB_AREAS }: { runs: Runs | null; previous: Runs | null; tests?: boolean; area?: AreaOf }) {
  const t = useTranslations('controller.workflows.kpis')
  const dur = useDuration()
  const name = useMetricName()
  return (
    <section className="space-y-2">
      <GroupLabel title={t('sections.runs')} hint={runs ? t('sections.runsHint') : t(tests ? 'sections.runsNoTests' : 'sections.runsNotSplit')} />
      {runs && (
        <WidgetArea area={area('runs')}>
          <MetricKpi key="runs" id="runs" label={name('runs')} value={count(runs.runs)} delta={delta(runs.runs, previous?.runs)} sub={t('sub.runs', { completed: runs.completed, failed: runs.failed })} />
          <MetricKpi key="success_rate" id="successRate" label={name('successRate')} value={pct(runs.successRate)} delta={delta(runs.successRate, previous?.successRate)} />
          <MetricKpi key="step_failure_rate" id="stepFailureRate" label={name('stepFailureRate')} value={pct(runs.stepFailureRate)} delta={delta(runs.stepFailureRate, previous?.stepFailureRate)} invert sub={t('sub.steps', { count: runs.steps })} />
          <MetricKpi key="median_run" id="medianRun" label={name('medianRun')} value={dur(runs.medianMs)} delta={delta(runs.medianMs, previous?.medianMs)} invert />
        </WidgetArea>
      )}
    </section>
  )
}
