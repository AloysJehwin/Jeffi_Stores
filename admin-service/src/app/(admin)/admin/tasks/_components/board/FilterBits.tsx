'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import type { IssueCard, Person } from '@/lib/tasks/types'
import { Avatar } from '../ui'

// Quick filter pieces the board and the backlog share.

/** A toggle chip; aria-pressed carries its state. */
export function FilterChip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`control-sm shrink-0 border text-xs font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${on ? 'border-accent-500 bg-accent-500/10 text-accent-600' : 'border-border-default bg-surface-elevated text-foreground-secondary hover:bg-surface-secondary'}`}
    >
      {children}
    </button>
  )
}

/** Everyone with an issue in `cards` (unassigned last), as avatars; a click toggles "assignee:<id|none>". `people` names a chosen person who has none left. */
export function PeopleFilter({ cards, people: known = [], chips, onToggle }: { cards: IssueCard[]; people?: Person[]; chips: string[]; onToggle: (chip: string) => void }) {
  const t = useTranslations('admin.tasks')
  const people = new Map<string, Person>()
  let nobody = false
  for (const c of cards) {
    if (c.assignee) people.set(c.assignee.id, c.assignee)
    else nobody = true
  }
  const list: (Person | null)[] = [...people.values()].sort((a, b) => a.name.localeCompare(b.name))
  for (const chip of chips) {
    // Keep a chosen person visible after their issues are filtered away, so the chip can be turned off.
    const id = chip.startsWith('assignee:') ? chip.slice(9) : null
    if (id && id !== 'none' && !people.has(id)) list.push(known.find(p => p.id === id) ?? { id, name: '?' })
    if (id === 'none') nobody = true
  }
  if (nobody) list.push(null)
  if (!list.length) return null
  return (
    <div role="group" aria-label={t('board.filter.people')} className="flex max-w-full items-center gap-1.5 overflow-x-auto p-1 max-md:gap-3 max-md:p-1.5">
      {list.map(p => {
        const chip = `assignee:${p?.id ?? 'none'}`
        const on = chips.includes(chip)
        const name = p?.name ?? t('people.unassigned')
        return (
          <button
            key={chip}
            type="button"
            aria-pressed={on}
            aria-label={t('board.filter.person', { name })}
            title={name}
            onClick={() => onToggle(chip)}
            className={`shrink-0 rounded-full transition max-md:relative max-md:hit-44 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${on ? 'ring-2 ring-accent-500 ring-offset-1' : 'opacity-75 hover:opacity-100'}`}
          >
            <Avatar person={p} size="h-8 w-8 text-[11px]" />
          </button>
        )
      })}
    </div>
  )
}
