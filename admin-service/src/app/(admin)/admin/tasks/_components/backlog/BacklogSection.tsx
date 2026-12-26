'use client'

import type { ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useDroppable } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { ChevronRight, Target } from 'lucide-react'
import { formatDisplay } from '@/components/ui/DatePicker'
import type { IssueCard, Sprint, TaskStatus } from '@/lib/tasks/types'
import type { MoveGroup } from '../board/MoveMenu'
import { sectionDropId } from './backlog-logic'
import BacklogRow from './BacklogRow'

export interface BacklogSectionProps {
  /** A sprint id, or BACKLOG. */
  sectionKey: string
  sprint: Sprint | null
  /** Rows shown after filters. */
  cards: IssueCard[]
  /** The whole section, filters aside. */
  count: number
  points: number
  statuses: TaskStatus[]
  open: boolean
  onToggle: () => void
  selected: Set<string>
  /** Both absent for readers: no selection, no drag, no Move to. */
  onSelect?: (id: string, shift: boolean) => void
  onOpen: (key: string) => void
  moveGroupsFor?: (card: IssueCard) => () => MoveGroup[]
  actions?: ReactNode
  footer?: ReactNode
}

/** A sprint (or the backlog): a header with its numbers and actions, then its rows as one drop target. */
export default function BacklogSection({ sectionKey, sprint, cards, count, points, statuses, open, onToggle, selected, onSelect, onOpen, moveGroupsFor, actions, footer }: BacklogSectionProps) {
  const t = useTranslations('admin.tasks')
  const locale = useLocale()
  const dropId = sectionDropId(sectionKey)
  const { setNodeRef, isOver } = useDroppable({ id: dropId })
  const title = sprint ? sprint.name : t('backlog.title')
  const dates =
    sprint && (sprint.startDate || sprint.endDate)
      ? t('backlog.dates', { start: sprint.startDate ? formatDisplay(sprint.startDate, locale) : '?', end: sprint.endDate ? formatDisplay(sprint.endDate, locale) : '?' })
      : null
  return (
    <section ref={setNodeRef} aria-label={title} className={`overflow-hidden rounded-xl border bg-surface-elevated transition-shadow ${isOver ? 'border-accent-500 ring-2 ring-accent-500/30' : 'border-border-default'}`}>
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1.5 bg-surface-secondary px-3 py-2">
        <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-w-0 items-center gap-1.5 rounded text-start focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500">
          <ChevronRight className={`h-4 w-4 shrink-0 text-foreground-muted transition-transform ${open ? 'rotate-90' : ''}`} aria-hidden />
          <h3 className="truncate text-sm font-semibold text-foreground">{title}</h3>
        </button>
        {sprint?.state === 'active' && <span className="rounded-full bg-green-500/10 px-2 py-0.5 text-[11px] font-semibold text-green-700 dark:text-green-400">{t('backlog.active')}</span>}
        {sprint && <span className="text-xs text-foreground-muted">{dates ?? t('backlog.noDates')}</span>}
        <span className="text-xs tabular-nums text-foreground-muted">
          {t('board.issueCount', { count })} · {t('backlog.points', { count: points })}
        </span>
        {actions && <div className="ms-auto flex flex-wrap items-center gap-1.5">{actions}</div>}
      </header>
      {open && sprint?.goal && (
        <p className="flex items-start gap-1 border-b border-border-default px-3 py-1.5 text-xs text-foreground-muted">
          <Target className="mt-0.5 h-3 w-3 shrink-0" role="img" aria-label={t('board.sprint.goal')} />
          <span className="break-words">{sprint.goal}</span>
        </p>
      )}
      {open && (
        <div>
          <SortableContext id={dropId} items={cards.map(c => c.id)} strategy={verticalListSortingStrategy}>
            {cards.map(c => (
              <BacklogRow
                key={c.id}
                card={c}
                status={statuses.find(s => s.id === c.statusId) ?? null}
                selected={selected.has(c.id)}
                onSelect={onSelect}
                onOpen={onOpen}
                moveGroups={moveGroupsFor?.(c)}
              />
            ))}
          </SortableContext>
          {!cards.length && <p className="px-3 py-5 text-center text-xs text-foreground-muted">{count ? t('backlog.noMatches') : t(sprint ? 'backlog.emptySprint' : 'backlog.empty')}</p>}
          {footer && <div className="border-t border-border-default px-1.5 py-1">{footer}</div>}
        </div>
      )}
    </section>
  )
}
