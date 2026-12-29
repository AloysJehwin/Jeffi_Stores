'use client'

import type { MouseEvent, ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { formatDate, formatRelativeTime } from '@jeffi/i18n'
import type { TaskProject } from '@/lib/tasks/types'
import { Avatar, IssueKey, PriorityIcon, StatusPill, TypeIcon } from '../ui'
import { dueTone } from '../board/board-logic'
import { findStatus, type ListRow } from './list-logic'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { DetailLines, useCardDetails, useLackingDetails } from '@/components/admin/kit/card-details'

// The issue list: key, type, title, status, priority, assignee, due, sprint, labels, updated.
// A row click opens the side panel; writers get a checkbox per row for the bulk bar. The list's column menu
// shows, hides and orders the columns (and a phone card's details); the table stays its own for shift-click ranges.

const DUE_TONE = { overdue: 'font-semibold text-red-600 dark:text-red-400', soon: 'text-amber-600 dark:text-amber-400' }
const th = 'px-3 py-2 text-start text-[11px] font-semibold uppercase tracking-wide text-foreground-muted whitespace-nowrap'
const td = 'px-3 py-2 align-middle'
const box = 'h-4 w-4 cursor-pointer rounded border-border-default accent-accent-500'
const rowId = (r: ListRow) => r.id
// What a phone card shows by itself; the other chosen columns go under it as lines.
const ON_CARD: ReadonlySet<string> = new Set(['type', 'key', 'status', 'title', 'priority', 'assignee', 'due'])

interface IssueCol {
  key: string
  label: string
  th: string
  td: string
  render: (r: ListRow) => ReactNode
  /** The heading is for screen readers only. */
  quiet?: boolean
  /** The cell keeps its clicks from the row. */
  own?: boolean
}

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

  const cols: IssueCol[] = [
    { key: 'key', label: t('list.col.key'), th, td: `${td} whitespace-nowrap`, own: true, render: r => <IssueKey issueKey={r.key} done={r.category === 'done'} onOpen={() => onOpen(r.key)} /> },
    {
      key: 'type',
      label: t('list.col.type'),
      th: `${th} w-8`,
      td,
      quiet: true,
      render: r => (
        <span title={t(`type.${r.type}`)}>
          <TypeIcon type={r.type} />
        </span>
      ),
    },
    {
      key: 'title',
      label: t('list.col.title'),
      th: `${th} w-full`,
      td: `${td} max-w-0`,
      render: r => (
        <>
          <p className={`truncate font-medium ${r.category === 'done' ? 'text-foreground-muted' : 'text-foreground'}`} title={r.title}>
            {r.title}
          </p>
          {r.customer && <p className="truncate text-xs text-foreground-muted">{r.customer}</p>}
        </>
      ),
    },
    { key: 'status', label: t('list.col.status'), th, td: `${td} whitespace-nowrap`, render: r => <StatusPill status={findStatus(projects, r.statusId)} category={r.category} /> },
    {
      key: 'priority',
      label: t('list.col.priority'),
      th,
      td: `${td} whitespace-nowrap`,
      render: r => (
        <span className="inline-flex items-center gap-1.5">
          <PriorityIcon priority={r.priority} />
          <span className="text-xs">{t(`priority.${r.priority}`)}</span>
        </span>
      ),
    },
    {
      key: 'assignee',
      label: t('list.col.assignee'),
      th,
      td: `${td} whitespace-nowrap`,
      render: r => (
        <span className="inline-flex max-w-[10rem] items-center gap-1.5">
          <Avatar person={r.assignee} />
          <span className={`truncate text-xs ${r.assignee ? '' : 'text-foreground-muted'}`}>{r.assignee?.name || t('people.unassigned')}</span>
        </span>
      ),
    },
    { key: 'due', label: t('list.col.due'), th, td: `${td} whitespace-nowrap text-xs`, render: dueCell },
    {
      key: 'sprint',
      label: t('list.col.sprint'),
      th: `${th} hidden lg:table-cell`,
      td: `${td} hidden max-w-[10rem] truncate text-xs lg:table-cell`,
      render: r => r.sprintName ?? sprintName(r.sprintId) ?? <span className="text-foreground-muted">{t('list.backlog')}</span>,
    },
    {
      key: 'labels',
      label: t('list.col.labels'),
      th: `${th} hidden xl:table-cell`,
      td: `${td} hidden xl:table-cell`,
      render: r => (
        <span className="flex max-w-[12rem] flex-wrap gap-1">
          {r.labels.slice(0, 3).map(l => (
            <span key={l} className="truncate rounded border border-border-default px-1 text-[11px] text-foreground-muted">
              {l}
            </span>
          ))}
          {r.labels.length > 3 && <span className="text-[11px] text-foreground-muted">{t('board.card.moreLabels', { count: r.labels.length - 3 })}</span>}
        </span>
      ),
    },
    {
      key: 'updated',
      label: t('list.col.updated'),
      th: `${th} hidden lg:table-cell`,
      td: `${td} hidden whitespace-nowrap text-xs text-foreground-muted lg:table-cell`,
      render: r =>
        r.updatedAt && (
          <time dateTime={r.updatedAt} title={sf.date(r.updatedAt, { dateStyle: 'medium', timeStyle: 'short' })}>
            {formatRelativeTime(r.updatedAt, locale)}
          </time>
        ),
    },
  ]
  const chosen = useCardDetails({ list: 'tasks', details: cols, rows, id: rowId })
  const byKey = new Map(cols.map(c => [c.key, c]))
  const shown = chosen.map((d): IssueCol => byKey.get(d.key) ?? { key: d.key, label: d.label, th, td: `${td} whitespace-nowrap text-xs`, render: d.render })
  const on = new Set(chosen.map(d => d.key))
  const lacking = useLackingDetails('tasks', chosen, ON_CARD)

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
              {shown.map(c => (
                <th key={c.key} className={c.th}>
                  {c.quiet ? <span className="sr-only">{c.label}</span> : c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(r => {
              const on = selection?.selected.has(r.id)
              return (
                <tr key={r.id} onClick={() => onOpen(r.key)} className={`cursor-pointer border-b border-border-default last:border-0 hover:bg-surface-secondary ${on ? 'bg-surface-secondary' : ''}`}>
                  {selection && <td className={td}>{check(r)}</td>}
                  {shown.map(c => (
                    <td key={c.key} className={c.td} onClick={c.own ? stop : undefined}>
                      {c.render(r)}
                    </td>
                  ))}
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
                {on.has('type') && <TypeIcon type={r.type} />}
                {on.has('key') && <IssueKey issueKey={r.key} done={r.category === 'done'} onOpen={() => onOpen(r.key)} />}
                {on.has('status') && (
                  <span className="ms-auto">
                    <StatusPill status={findStatus(projects, r.statusId)} category={r.category} />
                  </span>
                )}
              </div>
              {on.has('title') && <p className="line-clamp-2 text-sm font-medium text-foreground">{r.title}</p>}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                {on.has('priority') && (
                  <span className="inline-flex items-center gap-1">
                    <PriorityIcon priority={r.priority} />
                    {t(`priority.${r.priority}`)}
                  </span>
                )}
                {on.has('assignee') && (
                  <span className="inline-flex items-center gap-1">
                    <Avatar person={r.assignee} size="h-5 w-5 text-[9px]" />
                    {r.assignee?.name || t('people.unassigned')}
                  </span>
                )}
                {on.has('due') && dueCell(r)}
              </div>
              <DetailLines r={r} details={lacking} />
            </div>
          </li>
        ))}
      </ul>
    </>
  )
}
