'use client'

import type { ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { formatRelativeTime } from '@jeffi/i18n'
import type { ActivityEntry, DashboardPayload } from '@/lib/tasks/types'
import { Avatar, IssueKey, minutesLabel, useStatusName } from '../ui'
import { activityLine } from './dashboard-logic'
import { Gadget, GadgetEmpty, type OpenIssue } from './GadgetFrame'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'

// Team gadgets: open work per person and the latest changes.

export function WorkloadGadget({ data }: { data: DashboardPayload | null }) {
  const t = useTranslations('admin.tasks')
  const rows = data?.workload ?? []
  const max = Math.max(1, ...rows.map(r => r.open))
  return (
    <Gadget title={t('dashboard.gadgets.workload')} hint={t('dashboard.workload.hint')} loading={!data}>
      {!rows.length ? (
        <GadgetEmpty>{t('dashboard.workload.empty')}</GadgetEmpty>
      ) : (
        <ul className="space-y-2.5">
          {rows.map(r => {
            const name = r.assignee?.name ?? t('people.unassigned')
            const overdue = Math.min(r.overdue, r.open)
            return (
              <li key={r.assignee?.id ?? 'unassigned'} className="flex items-center gap-2">
                <Avatar person={r.assignee} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="truncate font-medium text-foreground">{name}</span>
                    <span className="shrink-0 tabular-nums text-foreground-secondary">
                      {t('dashboard.workload.open', { count: r.open })}
                      {overdue > 0 && <span className="ms-2 text-red-600 dark:text-red-400">{t('dashboard.workload.overdue', { count: overdue })}</span>}
                    </span>
                  </div>
                  <div className="mt-1 flex h-1.5 overflow-hidden rounded-full bg-surface-secondary" aria-hidden>
                    {overdue > 0 && <div className="h-full bg-red-500" style={{ width: `${(overdue / max) * 100}%` }} />}
                    <div className="h-full bg-accent-500" style={{ width: `${((r.open - overdue) / max) * 100}%` }} />
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </Gadget>
  )
}

function ActivityItem({ entry, onOpen }: { entry: ActivityEntry; onOpen: OpenIssue }) {
  const t = useTranslations('admin.tasks')
  const locale = useLocale()
  const sf = useStoreFormatters()
  const statusName = useStatusName()
  const line = activityLine(entry)
  const actor = entry.actor?.name ?? t('dashboard.activity.someone')
  const b = (chunks: ReactNode) => <strong className="font-semibold text-foreground">{chunks}</strong>
  const values: Record<string, string | number> = { actor }
  if (line.key === 'status') Object.assign(values, { from: statusName(line.from), to: statusName(line.to) })
  if (line.key === 'assigned' || line.key === 'sprint' || line.key === 'attached' || line.key === 'attachmentRemoved') values.name = line.name
  if (line.key === 'priority') values.priority = t(`priority.${line.priority}`)
  if (line.key === 'linked') values.key = line.issueKey
  if (line.key === 'logged') values.time = minutesLabel(line.minutes)
  // i18n-keys: admin.tasks.dashboard.activity.fields.*
  if (line.key === 'field') values.field = t(`dashboard.activity.fields.${line.field}`)
  return (
    <li className="flex gap-2.5 py-2">
      <Avatar person={entry.actor} />
      <div className="min-w-0 flex-1">
        <p className="text-sm text-foreground-secondary [overflow-wrap:anywhere]">{t.rich(`dashboard.activity.${line.key}`, { ...values, b })}</p>
        <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-foreground-muted">
          <IssueKey issueKey={entry.issueKey} onOpen={() => onOpen(entry.issueKey)} className="shrink-0" />
          <button type="button" onClick={() => onOpen(entry.issueKey)} className="min-w-0 truncate text-start hover:underline focus:outline-none focus-visible:underline">
            {entry.issueTitle}
          </button>
          <span aria-hidden>·</span>
          <time dateTime={entry.createdAt} title={sf.date(entry.createdAt, { dateStyle: 'medium', timeStyle: 'short' })} className="shrink-0 whitespace-nowrap">
            {formatRelativeTime(entry.createdAt, locale)}
          </time>
        </p>
      </div>
    </li>
  )
}

export function ActivityGadget({ data, onOpen }: { data: DashboardPayload | null; onOpen: OpenIssue }) {
  const t = useTranslations('admin.tasks')
  const entries = data?.activity ?? []
  return (
    <Gadget title={t('dashboard.gadgets.activity')} loading={!data}>
      {!entries.length ? (
        <GadgetEmpty>{t('dashboard.activity.empty')}</GadgetEmpty>
      ) : (
        <ul className="max-h-96 divide-y divide-border-default overflow-y-auto pe-1">
          {entries.map(e => (
            <ActivityItem key={e.id} entry={e} onOpen={onOpen} />
          ))}
        </ul>
      )}
    </Gadget>
  )
}
