'use client'

import type { MouseEvent } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { CalendarDays, ListChecks } from 'lucide-react'
import { formatDisplay } from '@/components/ui/DatePicker'
import type { IssueCard } from '@/lib/tasks/types'
import { Avatar, IssueKey, PriorityIcon, TypeIcon } from '../ui'
import { dueTone } from './board-logic'
import MoveMenu, { type MoveGroup } from './MoveMenu'

const DUE_CLS = {
  overdue: 'bg-red-500/10 text-red-700 dark:text-red-400',
  soon: 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
  none: 'bg-surface-secondary text-foreground-muted',
}

export interface BoardCardProps {
  card: IssueCard
  onOpen: (key: string) => void
  /** Built when the menu opens; absent on the drag overlay. */
  moveGroups?: () => MoveGroup[]
}

/** The card's face, shared by the sortable card and the drag overlay. */
export function BoardCardView({ card, onOpen, moveGroups, lifted }: BoardCardProps & { lifted?: boolean }) {
  const t = useTranslations('admin.tasks')
  const locale = useLocale()
  const done = card.statusCategory === 'done'
  const tone = dueTone(card.dueDate, done)
  const extra = card.labels.slice(2)
  return (
    <div className={`group/card rounded-lg border bg-surface-elevated p-2.5 text-start transition-shadow ${lifted ? 'rotate-1 border-accent-500 shadow-xl' : 'border-border-default shadow-sm hover:border-border-secondary hover:shadow'}`}>
      <div className="flex items-start gap-1">
        <p className={`line-clamp-2 min-w-0 flex-1 break-words text-sm ${done ? 'text-foreground-muted' : 'text-foreground'}`}>{card.title}</p>
        {moveGroups && (
          <span className="-me-1 -mt-1 shrink-0 md:opacity-0 md:group-hover/card:opacity-100 md:group-focus-within/card:opacity-100">
            <MoveMenu label={t('board.move.menu', { key: card.key })} groups={moveGroups} />
          </span>
        )}
      </div>

      {(card.labels.length > 0 || card.parentKey) && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1">
          {card.parentKey && (
            <span className="rounded bg-violet-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-violet-700 dark:text-violet-300" title={t('board.card.parent', { key: card.parentKey })}>
              {card.parentKey}
            </span>
          )}
          {card.labels.slice(0, 2).map(l => (
            <span key={l} className="max-w-[8rem] truncate rounded bg-surface-secondary px-1.5 py-0.5 text-[10px] font-medium text-foreground-secondary">
              {l}
            </span>
          ))}
          {extra.length > 0 && (
            <span className="rounded bg-surface-secondary px-1.5 py-0.5 text-[10px] font-medium text-foreground-muted" title={extra.join(', ')}>
              {t('board.card.moreLabels', { count: extra.length })}
            </span>
          )}
        </div>
      )}

      <div className="mt-2 flex items-center gap-1.5">
        <TypeIcon type={card.type} className="h-3.5 w-3.5" />
        <IssueKey issueKey={card.key} done={done} onOpen={() => onOpen(card.key)} />
        <span className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-1.5">
          {card.dueDate && (
            <span
              className={`inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] font-medium ${DUE_CLS[tone ?? 'none']}`}
              title={tone === 'overdue' ? t('board.card.overdue', { date: formatDisplay(card.dueDate, locale) }) : t('board.card.due', { date: formatDisplay(card.dueDate, locale) })}
            >
              <CalendarDays className="h-3 w-3" aria-hidden />
              {formatDisplay(card.dueDate, locale)}
            </span>
          )}
          {card.subtasks.total > 0 && (
            <span className="inline-flex items-center gap-0.5 text-[10px] tabular-nums text-foreground-muted" title={t('board.card.subtasks', { done: card.subtasks.done, total: card.subtasks.total })}>
              <ListChecks className="h-3 w-3" aria-hidden />
              {card.subtasks.done}/{card.subtasks.total}
            </span>
          )}
          {card.storyPoints != null && (
            <span className="min-w-[1.25rem] rounded-full bg-surface-secondary px-1.5 text-center text-[10px] font-semibold tabular-nums text-foreground-secondary" title={t('board.card.points', { count: card.storyPoints })}>
              {card.storyPoints}
            </span>
          )}
          <PriorityIcon priority={card.priority} className="h-3.5 w-3.5" />
          <Avatar person={card.assignee} size="h-5 w-5 text-[9px]" />
        </span>
      </div>
    </div>
  )
}

/** A draggable card: drag it, press Space to pick it up with the keyboard, Enter or a click opens the issue.
 *  Without moveGroups (a reader) it only opens. */
export default function BoardCard({ card, onOpen, moveGroups }: BoardCardProps) {
  const t = useTranslations('admin.tasks')
  const fixed = !moveGroups
  const s = useSortable({ id: card.id, disabled: fixed, attributes: { role: 'group', roleDescription: fixed ? undefined : t('board.card.roleDescription') } })
  const openFrom = (e: MouseEvent) => {
    // The key link and the menu answer their own clicks.
    if ((e.target as Element).closest('a, button, [role="menu"]')) return
    onOpen(card.key)
  }
  return (
    <div
      ref={s.setNodeRef}
      style={{ transform: CSS.Translate.toString(s.transform), transition: s.transition }}
      {...s.attributes}
      {...s.listeners}
      aria-label={`${card.key} ${card.title}`}
      onClick={openFrom}
      onKeyDown={e => {
        s.listeners?.onKeyDown?.(e)
        if (e.key === 'Enter' && e.target === e.currentTarget && !s.isDragging && !e.defaultPrevented) {
          e.preventDefault()
          onOpen(card.key)
        }
      }}
      className={`touch-manipulation rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${fixed ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'} ${s.isDragging ? 'opacity-40' : ''}`}
    >
      <BoardCardView card={card} onOpen={onOpen} moveGroups={moveGroups} />
    </div>
  )
}
