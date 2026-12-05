'use client'

import { useTranslations } from 'next-intl'
import { CompactStat, ListRows, numStr, hoursStr } from '@/components/admin/dashboard/Primitives'
import { ap } from '@/lib/shared/admin-path'
import type { Workload, Assignee, NotesWeek } from '@/lib/shared/crm-insights-shared'

function Sparkline({ weeks }: { weeks: NotesWeek[] }) {
  const t = useTranslations('admin.customers')
  const max = Math.max(1, ...weeks.map(w => w.count))
  return (
    <div className="flex items-end gap-1 h-10">
      {weeks.map(w => (
        <div key={w.week} className="flex-1 flex flex-col justify-end h-full" title={t('crm.workload.weekNotes', { week: w.week, n: String(w.count) })}>
          <div
            className="w-full rounded-sm bg-accent-500/40"
            style={{ height: `${Math.max(w.count > 0 ? 8 : 2, Math.round((w.count / max) * 100))}%` }}
          />
        </div>
      ))}
    </div>
  )
}

export default function WorkloadCard({
  workload,
  tasksByAssignee,
  notesPerWeek,
}: {
  workload: Workload
  tasksByAssignee: Assignee[]
  notesPerWeek: NotesWeek[]
}) {
  const t = useTranslations('admin.customers')
  const empty =
    workload.open === 0 &&
    workload.overdue === 0 &&
    tasksByAssignee.length === 0 &&
    notesPerWeek.every(w => w.count === 0)
  if (empty) return null

  const rows = tasksByAssignee.map(a => ({
    key: a.id || a.name,
    primary: a.name,
    secondary: a.overdue > 0 ? t('crm.workload.overdueCount', { n: numStr(a.overdue) }) : undefined,
    value: numStr(a.open),
    href: ap('/admin/tasks?status=open'),
  }))

  return (
    <div className="bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-5">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground mb-4">{t('crm.workload.title')}</h2>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
        <CompactStat label={t('crm.workload.openTasks')} value={numStr(workload.open)} />
        <CompactStat
          label={t('crm.workload.overdue')}
          value={numStr(workload.overdue)}
          tone={workload.overdue > 0 ? 'text-red-600 dark:text-red-400' : undefined}
        />
        <CompactStat label={t('crm.workload.autoCreated')} value={numStr(workload.openAuto)} />
        <CompactStat label={t('crm.workload.medianClose')} value={hoursStr(workload.medianHours)} />
      </div>

      {rows.length > 0 && (
        <>
          <p className="text-[11px] uppercase tracking-wide text-foreground-muted font-medium mb-1">
            {t('crm.workload.byAssignee')}
          </p>
          <ListRows rows={rows} />
        </>
      )}

      {notesPerWeek.length > 0 && (
        <div className="mt-4">
          <p className="text-[11px] uppercase tracking-wide text-foreground-muted font-medium mb-2">{t('crm.workload.notesPerWeek')}</p>
          <Sparkline weeks={notesPerWeek} />
        </div>
      )}
    </div>
  )
}
