'use client'

import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { DonutSplit } from '@/components/admin/kit'
import type { DashboardPayload, StatusCategory } from '@/lib/tasks/types'
import { sumOf } from './dashboard-logic'
import { Gadget, GadgetEmpty, useDay } from './GadgetFrame'
import LineChart, { countLabel } from './LineChart'

// Trend gadgets: created vs resolved over the period, the active sprint's burndown and the status split.

const CREATED = 'rgb(239 68 68)'
const RESOLVED = 'rgb(16 185 129)'
const REMAINING = 'rgb(59 130 246)'
const IDEAL = 'rgb(148 163 184)'
const CATEGORY_COLOR: Record<StatusCategory, string> = { todo: 'rgb(148 163 184)', in_progress: 'rgb(59 130 246)', done: 'rgb(16 185 129)' }

export function CreatedResolvedGadget({ data, days }: { data: DashboardPayload | null; days: number }) {
  const t = useTranslations('admin.tasks')
  const points = data?.createdResolved ?? []
  const created = sumOf(points.map(p => p.created))
  const resolved = sumOf(points.map(p => p.resolved))
  return (
    <Gadget title={t('dashboard.gadgets.created_resolved')} hint={t('dashboard.scope.period', { days })} loading={!data}>
      {created + resolved === 0 ? (
        <GadgetEmpty>{t('dashboard.createdResolved.empty')}</GadgetEmpty>
      ) : (
        <>
          <p className="mb-2 text-xs text-foreground-muted">{t('dashboard.createdResolved.totals', { created, resolved })}</p>
          <LineChart
            dates={points.map(p => p.date)}
            ariaLabel={t('dashboard.createdResolved.aria', { created, resolved, days })}
            lines={[
              { key: 'created', label: t('dashboard.createdResolved.created'), color: CREATED, values: points.map(p => p.created) },
              { key: 'resolved', label: t('dashboard.createdResolved.resolved'), color: RESOLVED, values: points.map(p => p.resolved) },
            ]}
          />
        </>
      )}
    </Gadget>
  )
}

export function BurndownGadget({ data }: { data: DashboardPayload | null }) {
  const t = useTranslations('admin.tasks')
  const day = useDay()
  const burndown = data?.burndown ?? null
  const points = burndown?.points ?? []
  const sprint = burndown?.sprint
  const first = points[0]
  const last = points[points.length - 1]
  return (
    <Gadget title={t('dashboard.gadgets.burndown')} hint={sprint?.name} loading={!data}>
      {!sprint || !first || !last ? (
        <GadgetEmpty>{t('dashboard.burndown.empty')}</GadgetEmpty>
      ) : (
        <>
          <p className="mb-2 flex flex-wrap gap-x-3 text-xs text-foreground-muted">
            {sprint.startDate && sprint.endDate && <span>{t('dashboard.burndown.dates', { start: day(sprint.startDate), end: day(sprint.endDate) })}</span>}
            <span>{t('dashboard.burndown.left', { left: countLabel(last.remaining), total: countLabel(first.ideal) })}</span>
          </p>
          <LineChart
            dates={points.map(p => p.date)}
            ariaLabel={t('dashboard.burndown.aria', { name: sprint.name, left: countLabel(last.remaining), total: countLabel(first.ideal) })}
            lines={[
              { key: 'remaining', label: t('dashboard.burndown.remaining'), color: REMAINING, values: points.map(p => p.remaining) },
              { key: 'ideal', label: t('dashboard.burndown.ideal'), color: IDEAL, values: points.map(p => p.ideal), dashed: true },
            ]}
          />
        </>
      )}
    </Gadget>
  )
}

export function StatusGadget({ data, days }: { data: DashboardPayload | null; days: number }) {
  const t = useTranslations('admin.tasks')
  const slices = data?.statusPie ?? []
  const total = sumOf(slices.map(s => s.count))
  return (
    <Gadget title={t('dashboard.gadgets.status_pie')} hint={t('dashboard.status.hint', { days })} loading={!data}>
      {total === 0 ? (
        <GadgetEmpty>{t('dashboard.status.empty')}</GadgetEmpty>
      ) : (
        <div className="space-y-3">
          <DonutSplit
            segments={slices.map(s => ({ label: t(`status.${s.category}`), value: s.count, color: CATEGORY_COLOR[s.category] ?? IDEAL }))}
            centerValue={formatNumber(total)}
            centerLabel={t('dashboard.status.issues', { count: total })}
          />
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-foreground-secondary">
            {slices.map(s => (
              <li key={s.category}>{t('dashboard.status.count', { status: t(`status.${s.category}`), count: s.count })}</li>
            ))}
          </ul>
        </div>
      )}
    </Gadget>
  )
}
