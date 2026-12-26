'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { useDroppable } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { ChevronRight } from 'lucide-react'
import type { BoardColumn, IssueCard } from '@/lib/tasks/types'
import { Avatar, PriorityIcon, TypeIcon, useStatusName } from '../ui'
import { columnOver, type Lane } from './board-logic'
import BoardCard from './BoardCard'
import type { MoveGroup } from './MoveMenu'

// The board grid: column headers, then one row of cells per swimlane, then the per-column create row.

const COL = 'w-[min(18rem,82vw)] shrink-0'

export function ColumnHeader({ column, shown }: { column: BoardColumn; shown: number }) {
  const t = useTranslations('admin.tasks')
  const statusName = useStatusName()
  const over = columnOver(column)
  const limit = column.status.wipLimit
  return (
    <div
      data-over-limit={over || undefined}
      title={over ? t('board.column.overLimit') : undefined}
      className={`${COL} flex h-9 items-center gap-2 rounded-lg px-3 ${over ? 'bg-red-500/10 text-red-700 dark:text-red-400' : 'bg-surface-secondary text-foreground-secondary'}`}
    >
      {column.status.color && <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: column.status.color }} />}
      <h3 className="min-w-0 truncate text-xs font-semibold uppercase tracking-wide">{statusName(column.status)}</h3>
      <span className="text-xs tabular-nums opacity-70" aria-label={t('board.issueCount', { count: shown })}>
        {shown}
      </span>
      {limit ? (
        <span className="ms-auto text-xs font-medium tabular-nums" aria-label={t('board.column.wip', { count: column.total, limit })}>
          {column.total} / {limit}
        </span>
      ) : null}
    </div>
  )
}

function LaneTitle({ lane }: { lane: Lane }) {
  const t = useTranslations('admin.tasks')
  if (lane.kind === 'assignee') {
    return (
      <>
        <Avatar person={lane.person} size="h-5 w-5 text-[9px]" />
        <span className="truncate">{lane.person?.name ?? t('people.unassigned')}</span>
      </>
    )
  }
  if (lane.kind === 'epic') {
    return lane.epic ? (
      <>
        <span aria-hidden>
          <TypeIcon type="epic" className="h-3.5 w-3.5" />
        </span>
        <span className="font-mono text-xs text-foreground-muted">{lane.epic.key}</span>
        <span className="truncate">{lane.epic.title}</span>
      </>
    ) : (
      <span className="truncate">{t('board.lane.noEpic')}</span>
    )
  }
  if (lane.kind === 'priority' && lane.priority) {
    return (
      <>
        <span aria-hidden>
          <PriorityIcon priority={lane.priority} className="h-3.5 w-3.5" />
        </span>
        <span className="truncate">{t(`priority.${lane.priority}`)}</span>
      </>
    )
  }
  return null
}

export interface CellProps {
  id: string
  cards: IssueCard[]
  onOpen: (key: string) => void
  /** Absent for readers: cards then neither drag nor offer Move to. */
  moveGroupsFor?: (card: IssueCard) => () => MoveGroup[]
  footer?: ReactNode
}

/** One column within one lane: a drop target holding its sortable cards. */
export function BoardCell({ id, cards, onOpen, moveGroupsFor, footer }: CellProps) {
  const t = useTranslations('admin.tasks')
  const { setNodeRef, isOver } = useDroppable({ id })
  return (
    <div ref={setNodeRef} className={`${COL} flex min-h-[5rem] flex-col gap-2 rounded-xl bg-surface-secondary p-1.5 transition-shadow ${isOver ? 'ring-2 ring-accent-500' : ''}`}>
      <SortableContext id={id} items={cards.map(c => c.id)} strategy={verticalListSortingStrategy}>
        {cards.map(c => (
          <BoardCard key={c.id} card={c} onOpen={onOpen} moveGroups={moveGroupsFor?.(c)} />
        ))}
      </SortableContext>
      {!cards.length && !footer && <p className="m-auto px-2 py-4 text-center text-xs text-foreground-muted">{t('board.column.empty')}</p>}
      {footer && <div className="mt-auto">{footer}</div>}
    </div>
  )
}

export interface BoardLanesProps {
  columns: BoardColumn[]
  /** Cards each status shows after filters. */
  shown: Record<string, number>
  lanes: Lane[]
  cardsIn: (laneKey: string, statusId: string) => IssueCard[]
  cellId: (laneKey: string, statusId: string) => string
  collapsed: Set<string>
  onToggleLane: (key: string) => void
  onOpen: (key: string) => void
  moveGroupsFor?: (card: IssueCard) => () => MoveGroup[]
  /** The quick create under a column. */
  footer?: (column: BoardColumn) => ReactNode
}

export default function BoardLanes({ columns, shown, lanes, cardsIn, cellId, collapsed, onToggleLane, onOpen, moveGroupsFor, footer }: BoardLanesProps) {
  const t = useTranslations('admin.tasks')
  const flat = lanes.length === 1 && lanes[0].kind === 'all'
  return (
    <div className="-mx-1 overflow-x-auto overscroll-x-contain px-1 pb-3">
      <div className="flex w-max min-w-full flex-col gap-2">
        <div className="flex gap-3">
          {columns.map(c => (
            <ColumnHeader key={c.status.id} column={c} shown={shown[c.status.id] ?? 0} />
          ))}
        </div>
        {lanes.map(lane => {
          const open = !collapsed.has(lane.key)
          const count = columns.reduce((n, c) => n + cardsIn(lane.key, c.status.id).length, 0)
          return (
            <section key={lane.key} className="space-y-2">
              {!flat && (
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => onToggleLane(lane.key)}
                  className="sticky start-0 flex max-w-[min(32rem,90vw)] items-center gap-2 rounded-lg px-1 py-1 text-sm font-medium text-foreground hover:bg-surface-secondary focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 max-md:hit-44"
                >
                  <ChevronRight className={`h-4 w-4 shrink-0 text-foreground-muted transition-transform ${open ? 'rotate-90' : ''}`} aria-hidden />
                  <LaneTitle lane={lane} />
                  <span className="shrink-0 text-xs font-normal text-foreground-muted">{t('board.issueCount', { count })}</span>
                </button>
              )}
              {open && (
                <div className="flex gap-3">
                  {columns.map(c => (
                    <BoardCell
                      key={c.status.id}
                      id={cellId(lane.key, c.status.id)}
                      cards={cardsIn(lane.key, c.status.id)}
                      onOpen={onOpen}
                      moveGroupsFor={moveGroupsFor}
                      footer={flat ? footer?.(c) : undefined}
                    />
                  ))}
                </div>
              )}
            </section>
          )
        })}
        {!flat && footer && (
          <div className="flex gap-3 border-t border-border-default pt-2">
            {columns.map(c => (
              <div key={c.status.id} className={COL}>
                {footer(c)}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
