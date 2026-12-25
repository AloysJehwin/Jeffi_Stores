'use client'

import { useTranslations } from 'next-intl'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import type { IssueCard, TaskStatus } from '@/lib/tasks/types'
import { Avatar, IssueKey, PriorityIcon, StatusPill, TypeIcon } from '../ui'
import MoveMenu, { type MoveGroup } from '../board/MoveMenu'

export interface BacklogRowProps {
  card: IssueCard
  status: TaskStatus | null
  selected: boolean
  /** shift = extend the selection from the last clicked row. Absent for readers: no checkbox. */
  onSelect?: (id: string, shift: boolean) => void
  onOpen: (key: string) => void
  /** Absent for readers: the row neither drags nor offers Move to. */
  moveGroups?: () => MoveGroup[]
}

const keepControlled = () => {}

/** The row's face, shared by the sortable row and the drag overlay. */
export function BacklogRowView({ card, status, selected, onSelect, onOpen, moveGroups, lifted }: BacklogRowProps & { lifted?: boolean }) {
  const t = useTranslations('admin.tasks')
  const done = card.statusCategory === 'done'
  return (
    <div className={`flex min-h-[44px] items-center gap-2 px-2 py-1.5 text-sm ${lifted ? 'rounded-lg border border-accent-500 bg-surface-elevated shadow-xl' : selected ? 'bg-accent-500/10' : 'bg-surface-elevated hover:bg-surface-secondary'}`}>
      {onSelect && (
        <input
          type="checkbox"
          checked={selected}
          aria-label={t('backlog.select', { key: card.key })}
          onClick={e => onSelect(card.id, e.shiftKey)}
          onChange={keepControlled}
          className="h-4 w-4 shrink-0 cursor-pointer accent-accent-500"
        />
      )}
      <TypeIcon type={card.type} className="h-3.5 w-3.5" />
      <IssueKey issueKey={card.key} done={done} onOpen={() => onOpen(card.key)} className="shrink-0" />
      <button type="button" onClick={() => onOpen(card.key)} className={`min-w-0 flex-1 truncate text-start hover:underline focus:outline-none focus-visible:underline ${done ? 'text-foreground-muted' : 'text-foreground'}`}>
        {card.title}
      </button>
      <span className="hidden shrink-0 items-center gap-1 lg:flex">
        {card.labels.slice(0, 2).map(l => (
          <span key={l} className="max-w-[7rem] truncate rounded bg-surface-secondary px-1.5 py-0.5 text-[10px] font-medium text-foreground-secondary">
            {l}
          </span>
        ))}
      </span>
      {card.parentKey && (
        <span className="hidden shrink-0 rounded bg-violet-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-violet-700 dark:text-violet-300 md:inline" title={t('board.card.parent', { key: card.parentKey })}>
          {card.parentKey}
        </span>
      )}
      <span className="hidden shrink-0 sm:inline">
        <StatusPill status={status} category={card.statusCategory} />
      </span>
      <span
        className="w-6 shrink-0 rounded-full bg-surface-secondary text-center text-[10px] font-semibold tabular-nums text-foreground-secondary"
        title={card.storyPoints != null ? t('board.card.points', { count: card.storyPoints }) : undefined}
      >
        {card.storyPoints ?? '-'}
      </span>
      <Avatar person={card.assignee} size="h-6 w-6 text-[10px]" />
      <PriorityIcon priority={card.priority} className="h-3.5 w-3.5" />
      {moveGroups && <MoveMenu label={t('board.move.menu', { key: card.key })} groups={moveGroups} />}
    </div>
  )
}

/** A draggable backlog row: drag it, or focus it and press Space; Enter opens the issue. Without moveGroups it only opens. */
export default function BacklogRow(props: BacklogRowProps) {
  const t = useTranslations('admin.tasks')
  const { card, onOpen } = props
  const fixed = !props.moveGroups
  const s = useSortable({ id: card.id, disabled: fixed, attributes: { role: 'group', roleDescription: fixed ? undefined : t('backlog.roleDescription') } })
  return (
    <div
      ref={s.setNodeRef}
      style={{ transform: CSS.Translate.toString(s.transform), transition: s.transition }}
      {...s.attributes}
      {...s.listeners}
      aria-label={`${card.key} ${card.title}`}
      onKeyDown={e => {
        s.listeners?.onKeyDown?.(e)
        if (e.key === 'Enter' && e.target === e.currentTarget && !s.isDragging && !e.defaultPrevented) {
          e.preventDefault()
          onOpen(card.key)
        }
      }}
      className={`touch-manipulation border-b border-border-default outline-none last:border-b-0 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-500 ${fixed ? '' : 'cursor-grab active:cursor-grabbing'} ${s.isDragging ? 'opacity-40' : ''}`}
    >
      <BacklogRowView {...props} />
    </div>
  )
}
