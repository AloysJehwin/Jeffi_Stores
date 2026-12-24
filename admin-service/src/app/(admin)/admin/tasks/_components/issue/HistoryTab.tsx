'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { formatDate, formatRelativeTime } from '@jeffi/i18n'
import { api } from '@/components/admin/kit'
import type { ActivityEntry, TaskProject } from '@/lib/tasks/types'
import { Avatar, minutesLabel, useStatusName } from '../ui'
import { HISTORY_FIELDS, historyLine, type HistoryValue } from './issue-logic'
import { Muted } from './parts'
import type { IssueControl } from './use-issue'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'

// The issue's history, newest first, as readable changes: who, what, from and to.

function useValueText(project: TaskProject | null) {
  const t = useTranslations('admin.tasks')
  const locale = useLocale()
  const sf = useStoreFormatters()
  const statusName = useStatusName()
  return (v: HistoryValue): string => {
    switch (v.kind) {
      case 'none':
        return t('issue.none')
      case 'text':
        return v.text
      case 'status':
        return statusName(v)
      case 'enum': {
        const key = v.ns === 'priority' ? `priority.${v.value}` : v.ns === 'type' ? `type.${v.value}` : `resolution.${v.value}`
        return t.has(key) ? t(key) : v.value
      }
      case 'day':
        return formatDate(`${v.value}T00:00:00Z`, locale, { dateStyle: 'medium' }, 'UTC')
      case 'instant':
        return sf.date(v.value, { dateStyle: 'medium', timeStyle: 'short' })
      case 'minutes':
        return minutesLabel(v.value)
      case 'list':
        return v.items.join(', ') || t('issue.none')
      case 'components':
        return v.ids.map(id => project?.components.find(c => c.id === id)?.name ?? '?').join(', ') || t('issue.none')
    }
  }
}

export default function HistoryTab({ ctl }: { ctl: IssueControl }) {
  const t = useTranslations('admin.tasks')
  const locale = useLocale()
  const sf = useStoreFormatters()
  const valueText = useValueText(ctl.project)
  const { issue } = ctl
  const [list, setList] = useState<ActivityEntry[] | null>(null)

  // Reloads when the issue changes, so edits made here show up.
  useEffect(() => {
    let live = true
    api<{ activity: ActivityEntry[] }>(`/api/admin/tasks/issues/${issue.id}/activity`)
      .then(({ ok, data }) => live && setList(ok ? [...(data.activity ?? [])].reverse() : []))
      .catch(() => live && setList([]))
    return () => {
      live = false
    }
  }, [issue.id, issue.updatedAt])

  if (list == null) return <Muted>{t('issue.loading')}</Muted>
  if (!list.length) return <Muted>{t('issue.history.none')}</Muted>

  const what = (e: ActivityEntry): ReactNode => {
    const line = historyLine(e)
    if (line.kind === 'event') {
      switch (line.key) {
        case 'attached':
        case 'attachmentRemoved':
          return t(`issue.history.${line.key}`, { name: line.name })
        case 'linked':
        case 'unlinked':
          return t(`issue.history.${line.key}`, { key: line.issueKey })
        case 'logged':
          return t('issue.history.logged', { time: minutesLabel(line.minutes) })
        default:
          return t(`issue.history.${line.key}`)
      }
    }
    const field = (HISTORY_FIELDS as readonly string[]).includes(line.field) ? t(`issue.history.field.${line.field}`) : t('issue.history.field.other')
    if (line.field === 'description' || line.field === 'project') return t('issue.history.changed', { field })
    return (
      <>
        {t('issue.history.changed', { field })}
        <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
          <span className="rounded bg-surface-secondary px-1.5 py-0.5 text-foreground-muted line-through">{valueText(line.from)}</span>
          <span aria-hidden className="text-foreground-muted">→</span>
          <span className="rounded bg-surface-secondary px-1.5 py-0.5 text-foreground">{valueText(line.to)}</span>
        </span>
      </>
    )
  }

  return (
    <ol className="space-y-3">
      {list.map(e => (
        <li key={e.id} className="flex gap-3">
          <Avatar person={e.actor} size="h-7 w-7 text-[11px]" />
          <div className="min-w-0 flex-1 text-sm">
            <p className="text-foreground">
              <span className="font-medium">{e.actor?.name ?? t('issue.someone')}</span>{' '}
              <time dateTime={e.createdAt} title={sf.date(e.createdAt, { dateStyle: 'medium', timeStyle: 'short' })} className="text-xs text-foreground-muted">
                {formatRelativeTime(e.createdAt, locale)}
              </time>
            </p>
            <div className="text-foreground-muted">{what(e)}</div>
          </div>
        </li>
      ))}
    </ol>
  )
}
