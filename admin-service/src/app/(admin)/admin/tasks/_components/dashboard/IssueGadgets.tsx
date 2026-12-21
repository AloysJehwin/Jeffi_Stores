'use client'

import { useTranslations } from 'next-intl'
import type { DashboardPayload, IssueCard, TaskStatus } from '@/lib/tasks/types'
import { StatusPill, useStatusName } from '../ui'
import { daysUntil } from '../board/board-logic'
import { groupByStatus } from './dashboard-logic'
import { Gadget, GadgetEmpty, IssueRow, useDay, type OpenIssue } from './GadgetFrame'

// The viewer's own issues: everything open assigned to them, and what is overdue or due this week.

export type StatusLookup = (id: string | null) => TaskStatus | undefined

/** The server sends at most this many per list. */
const LIST_CAP = 20

export function AssignedGadget({ data, statusOf, onOpen }: { data: DashboardPayload | null; statusOf: StatusLookup; onOpen: OpenIssue }) {
  const t = useTranslations('admin.tasks')
  const statusName = useStatusName()
  const cards = data?.assigned ?? []
  const groups = groupByStatus(cards, statusOf, (s, category) => (s ? statusName(s) : t(`status.${category}`)))
  const hint = !data ? undefined : cards.length >= LIST_CAP ? t('dashboard.assigned.top', { count: LIST_CAP }) : t('dashboard.assigned.count', { count: cards.length })
  return (
    <Gadget title={t('dashboard.gadgets.assigned')} hint={hint} loading={!data}>
      {!cards.length ? (
        <GadgetEmpty>{t('dashboard.assigned.empty')}</GadgetEmpty>
      ) : (
        <div className="space-y-3">
          {groups.map(g => (
            <section key={g.label} aria-label={g.label}>
              <div className="mb-0.5 flex items-center gap-2">
                <StatusPill status={{ key: null, name: g.label }} category={g.category} />
                <span className="text-xs tabular-nums text-foreground-muted">{g.issues.length}</span>
              </div>
              <ul className="divide-y divide-border-default">
                {g.issues.map(card => (
                  <IssueRow key={card.id} card={card} onOpen={onOpen} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </Gadget>
  )
}

function DueList({ title, cards, overdue, onOpen }: { title: string; cards: IssueCard[]; overdue?: boolean; onOpen: OpenIssue }) {
  const t = useTranslations('admin.tasks')
  const day = useDay()
  const when = (due: string) => {
    if (overdue) return day(due)
    const left = daysUntil(due)
    return left <= 0 ? t('dashboard.due.today') : left === 1 ? t('dashboard.due.tomorrow') : day(due)
  }
  return (
    <section aria-label={title}>
      <h4 className={`mb-0.5 text-xs font-semibold ${overdue ? 'text-red-600 dark:text-red-400' : 'text-foreground-secondary'}`}>
        {title} <span className="font-normal tabular-nums text-foreground-muted">{cards.length}</span>
      </h4>
      <ul className="divide-y divide-border-default">
        {cards.map(card => (
          <IssueRow
            key={card.id}
            card={card}
            onOpen={onOpen}
            note={
              card.dueDate && (
                <span
                  title={overdue ? t('dashboard.due.overdueSince', { date: day(card.dueDate) }) : t('dashboard.due.dueOn', { date: day(card.dueDate) })}
                  className={`shrink-0 whitespace-nowrap text-xs tabular-nums ${overdue ? 'font-medium text-red-600 dark:text-red-400' : 'text-foreground-muted'}`}
                >
                  {when(card.dueDate)}
                </span>
              )
            }
          />
        ))}
      </ul>
    </section>
  )
}

export function DueGadget({ data, onOpen }: { data: DashboardPayload | null; onOpen: OpenIssue }) {
  const t = useTranslations('admin.tasks')
  const overdue = data?.overdue ?? []
  const soon = data?.dueSoon ?? []
  return (
    <Gadget title={t('dashboard.gadgets.due')} hint={data ? t('dashboard.due.hint') : undefined} loading={!data}>
      {!overdue.length && !soon.length ? (
        <GadgetEmpty>{t('dashboard.due.empty')}</GadgetEmpty>
      ) : (
        <div className="space-y-3">
          {overdue.length > 0 && <DueList title={t('dashboard.due.overdue')} cards={overdue} overdue onOpen={onOpen} />}
          {soon.length > 0 && <DueList title={t('dashboard.due.soon')} cards={soon} onOpen={onOpen} />}
        </div>
      )}
    </Gadget>
  )
}
