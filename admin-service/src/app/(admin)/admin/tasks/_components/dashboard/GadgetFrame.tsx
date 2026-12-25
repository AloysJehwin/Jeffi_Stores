'use client'

import type { ReactNode } from 'react'
import { useLocale } from 'next-intl'
import { ChartCard, Sk } from '@/components/admin/kit'
import { formatDisplay } from '@/components/ui/DatePicker'
import type { IssueCard } from '@/lib/tasks/types'
import { IssueKey, PriorityIcon, TypeIcon } from '../ui'

// The card every gadget sits in, with its loading and empty states, and the issue row the lists share.

export type OpenIssue = (key: string) => void

export function Gadget({ title, hint, loading, action, children }: { title: string; hint?: string; loading?: boolean; action?: ReactNode; children?: ReactNode }) {
  return (
    <ChartCard title={title} hint={hint} action={action}>
      <div className="min-h-[10rem]" aria-busy={loading || undefined}>
        {loading ? <GadgetSkeleton /> : children}
      </div>
    </ChartCard>
  )
}

export function GadgetSkeleton() {
  return (
    <div className="space-y-3 py-1" data-testid="gadget-loading">
      <Sk className="h-3 w-2/5" />
      <Sk className="h-3 w-5/6" />
      <Sk className="h-3 w-3/4" />
      <Sk className="h-3 w-2/3" />
      <Sk className="h-3 w-1/2" />
    </div>
  )
}

export function GadgetEmpty({ children }: { children: ReactNode }) {
  return <p className="flex min-h-[10rem] items-center justify-center px-4 text-center text-xs text-foreground-muted">{children}</p>
}

/** One issue: type, key, title (both open the side panel), an optional note, priority. */
export function IssueRow({ card, onOpen, note }: { card: IssueCard; onOpen: OpenIssue; note?: ReactNode }) {
  return (
    <li className="flex min-h-[36px] items-center gap-2 py-1">
      <TypeIcon type={card.type} className="h-3.5 w-3.5" />
      <IssueKey issueKey={card.key} onOpen={() => onOpen(card.key)} className="shrink-0" />
      <button
        type="button"
        onClick={() => onOpen(card.key)}
        className="min-w-0 flex-1 truncate text-start text-sm text-foreground hover:underline focus:outline-none focus-visible:underline"
      >
        {card.title}
      </button>
      {note}
      <PriorityIcon priority={card.priority} className="h-3.5 w-3.5" />
    </li>
  )
}

/** A due date as the board shows it. */
export function useDay() {
  const locale = useLocale()
  return (ymd: string) => formatDisplay(ymd, locale)
}
