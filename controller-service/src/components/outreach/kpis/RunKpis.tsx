'use client'

import { useTranslations } from 'next-intl'
import { count, KpiGrid, pct } from '@/components/admin/kit/core'
import { GroupLabel } from '@/components/admin/kit/stats'
import { delta } from '@/lib/overview/period'
import type { RunKpis as Runs } from '@controller/lib/outreach/kpis/formulas'
import { MetricKpi } from './MetricInfo'
import { useDuration } from './format'

/** Runs, success rate, step failure rate and median run time from the daily stats; a note when the filters split them. */
export default function RunKpis({ runs, previous }: { runs: Runs | null; previous: Runs | null }) {
  const t = useTranslations('controller.workflows.kpis')
  const dur = useDuration()
  return (
    <section className="space-y-2">
      <GroupLabel title={t('sections.runs')} hint={runs ? t('sections.runsHint') : t('sections.runsNotSplit')} />
      {runs && (
        <KpiGrid>
          <MetricKpi id="runs" value={count(runs.runs)} delta={delta(runs.runs, previous?.runs)} sub={t('sub.runs', { completed: runs.completed, failed: runs.failed })} />
          <MetricKpi id="successRate" value={pct(runs.successRate)} delta={delta(runs.successRate, previous?.successRate)} />
          <MetricKpi id="stepFailureRate" value={pct(runs.stepFailureRate)} delta={delta(runs.stepFailureRate, previous?.stepFailureRate)} invert sub={t('sub.steps', { count: runs.steps })} />
          <MetricKpi id="medianRun" value={dur(runs.medianMs)} delta={delta(runs.medianMs, previous?.medianMs)} invert />
        </KpiGrid>
      )}
    </section>
  )
}
