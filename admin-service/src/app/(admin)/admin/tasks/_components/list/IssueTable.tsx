'use client'

import type { MouseEvent } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { formatDate, formatRelativeTime } from '@jeffi/i18n'
import type { TaskProject } from '@/lib/tasks/types'
import { Avatar, IssueKey, PriorityIcon, StatusPill, TypeIcon } from '../ui'
import { dueTone } from '../board/board-logic'
import { findStatus, type ListRow } from './list-logic'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'

// The issue list: key, type, title, status, priority, assignee, due, sprint, labels, updated.
// A row click opens the side panel; writers get a checkbox per row for the bulk bar.

const DUE_TONE = { overdue: 'font-semibold text-red-600 dark:text-red-400', soon: 'text-amber-600 dark:text-amber-400' }
const th = 'px-3 py-2 text-start text-[11px] font-semibold uppercase tracking-wide text-foreground-muted whitespace-nowrap'
const td = 'px-3 py-2 align-middle'
const box = 'h-4 w-4 cursor-pointer rounded border-border-default accent-accent-500'

export interface IssueTableProps {
  rows: ListRow[]
  projects: TaskProject[]
  sprintName: (id: string | null) => string | null
  onOpen: (key: string) => void
  /** Present for writers: row checkboxes and select-all. */
  selection?: {
    selected: Set<string>
    onToggle: (id: string, range: boolean) => void
    onToggleAll: () => void
  }
}

export default function IssueTable({ rows, projects, sprintName, onOpen, selection }: IssueTableProps) {
  const t = useTranslations('admin.tasks')
  const locale = useLocale()
  const sf = useStoreFormatters()
  const day = (d: string) => formatDate(`${d}T00:00:00Z`, locale, { day: 'numeric', month: 'short' }, 'UTC')
  const allOn = !!selection && rows.length > 0 && rows.every(r => selection.selected.has(r.id))
  const someOn = !!selection && rows.some(r => selection.selected.has(r.id))
  const stop = (e: MouseEvent) => e.stopPropagation()

  const dueCell = (r: ListRow) => {
    if (!r.dueDate) return <span className="text-foreground-muted">{t('list.noDue')}</span>
    const tone = dueTone(r.dueDate, r.category === 'done')
    return (
      <span className={tone ? DUE_TONE[tone] : 'text-foreground'} title={tone === 'overdue' ? t('list.overdue') : undefined}>
        {day(r.dueDate)}
      </span>
    )
  }

  const check = (r: ListRow) =>
    selection && (
      <input
        type="checkbox"
        className={box}
        aria-label={t('backlog.select', { key: r.key })}
        checked={selection.selected.has(r.id)}
        onClick={e => {
          e.stopPropagation()
          selection.onToggle(r.id, e.shiftKey)
        }}
        onChange={() => {}}
      />
    )

  return (
    <>
      <div className="relative hidden overflow-x-auto rounded-xl border border-border-default bg-surface-elevated md:block">
        <table className="w-full text-sm">
          <thead className="border-b border-border-default">
            <tr>
              {selection && (
                <th className={`${th} w-8`}>
                  <input
                    type="checkbox"
                    className={box}
                    aria-label={t('list.selectAll')}
                    checked={allOn}
                    ref={el => {
                      if (el) el.indeterminate = someOn && !allOn
                    }}
                    onChange={selection.onToggleAll}
                  />
                </th>
              )}
              <th className={th}>{t('list.col.key')}</th>
              <th className={`${th} w-8`}>
                <span className="sr-only">{t('list.col.type')}</span>
              </th>
              <th className={`${th} w-full`}>{t('list.col.title')}</th>
              <th className={th}>{t('list.col.status')}</th>
              <th className={th}>{t('list.col.priority')}</th>
              <th className={th}>{t('list.col.assignee')}</th>
              <th className={th}>{t('list.col.due')}</th>
              <th className={`${th} hidden lg:table-cell`}>{t('list.col.sprint')}</th>
              <th className={`${th} hidden xl:table-cell`}>{t('list.col.labels')}</th>
              <th className={`${th} hidden lg:table-cell`}>{t('list.col.updated')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(r => {
              const on = selection?.selected.has(r.id)
              return (
                <tr key={r.id} onClick={() => onOpen(r.key)} className={`cursor-pointer border-b border-border-default last:border-0 hover:bg-surface-secondary ${on ? 'bg-surface-secondary' : ''}`}>
                  {selection && <td className={td}>{check(r)}</td>}
                  <td className={`${td} whitespace-nowrap`} onClick={stop}>
                    <IssueKey issueKey={r.key} done={r.category === 'done'} onOpen={() => onOpen(r.key)} />
                  </td>
                  <td className={td}>
                    <span title={t(`type.${r.type}`)}>
                      <TypeIcon type={r.type} />
                    </span>
                  </td>
                  <td className={`${td} max-w-0`}>
                    <p className={`truncate font-medium ${r.category === 'done' ? 'text-foreground-muted' : 'text-foreground'}`} title={r.title}>
                      {r.title}
                    </p>
                    {r.customer && <p className="truncate text-xs text-foreground-muted">{r.customer}</p>}
                  </td>
                  <td className={`${td} whitespace-nowrap`}>
                    <StatusPill status={findStatus(projects, r.statusId)} category={r.category} />
                  </td>
                  <td className={`${td} whitespace-nowrap`}>
                    <span className="inline-flex items-center gap-1.5">
                      <PriorityIcon priority={r.priority} />
                      <span className="text-xs">{t(`priority.${r.priority}`)}</span>
                    </span>
                  </td>
                  <td className={`${td} whitespace-nowrap`}>
                    <span className="inline-flex max-w-[10rem] items-center gap-1.5">
                      <Avatar person={r.assignee} />
                      <span className={`truncate text-xs ${r.assignee ? '' : 'text-foreground-muted'}`}>{r.assignee?.name || t('people.unassigned')}</span>
                    </span>
                  </td>
                  <td className={`${td} whitespace-nowrap text-xs`}>{dueCell(r)}</td>
                  <td className={`${td} hidden max-w-[10rem] truncate text-xs lg:table-cell`}>{r.sprintName ?? sprintName(r.sprintId) ?? <span className="text-foreground-muted">{t('list.backlog')}</span>}</td>
                  <td className={`${td} hidden xl:table-cell`}>
                    <span className="flex max-w-[12rem] flex-wrap gap-1">
                      {r.labels.slice(0, 3).map(l => (
                        <span key={l} className="truncate rounded border border-border-default px-1 text-[11px] text-foreground-muted">
                          {l}
                        </span>
                      ))}
                      {r.labels.length > 3 && <span className="text-[11px] text-foreground-muted">{t('board.card.moreLabels', { count: r.labels.length - 3 })}</span>}
                    </span>
                  </td>
                  <td className={`${td} hidden whitespace-nowrap text-xs text-foreground-muted lg:table-cell`}>
                    {r.updatedAt && (
                      <time dateTime={r.updatedAt} title={sf.date(r.updatedAt, { dateStyle: 'medium', timeStyle: 'short' })}>
                        {formatRelativeTime(r.updatedAt, locale)}
                      </time>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <ul className="space-y-2 md:hidden">
        {rows.map(r => (
          <li key={r.id} onClick={() => onOpen(r.key)} className="flex cursor-pointer gap-3 rounded-xl border border-border-default bg-surface-elevated p-3">
            {selection && <div className="pt-0.5">{check(r)}</div>}
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex items-center gap-2" onClick={stop}>
                <TypeIcon type={r.type} />
                <IssueKey issueKey={r.key} done={r.category === 'done'} onOpen={() => onOpen(r.key)} />
                <span className="ms-auto">
                  <StatusPill status={findStatus(projects, r.statusId)} category={r.category} />
                </span>
              </div>
              <p className="line-clamp-2 text-sm font-medium text-foreground">{r.title}</p>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                <span className="inline-flex items-center gap-1">
                  <PriorityIcon priority={r.priority} />
                  {t(`priority.${r.priority}`)}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Avatar person={r.assignee} size="h-5 w-5 text-[9px]" />
                  {r.assignee?.name || t('people.unassigned')}
                </span>
                {dueCell(r)}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </>
  )
}
