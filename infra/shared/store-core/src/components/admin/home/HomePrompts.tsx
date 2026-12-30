'use client'

import { useTranslations } from 'next-intl'
import { MessageSquareReply, PackageX, TicketPercent, TrendingUp, Trophy, Truck, Undo2, XCircle, type LucideIcon } from 'lucide-react'
import type { CardIcon, CardTone, PromptCard } from '@/lib/admin/home/brief'

// Home's prompt cards: what is waiting first, general questions after. A click sends the card's English prompt.

const ICONS: Record<CardIcon, LucideIcon> = { Truck, PackageX, Undo2, MessageSquareReply, XCircle, TrendingUp, Trophy, TicketPercent }

export const TONES: Record<CardTone, string> = {
  red: 'bg-red-50 text-red-600 dark:bg-red-500/15 dark:text-red-300',
  amber: 'bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300',
  sky: 'bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300',
  emerald: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300',
}

export const CARD =
  'rounded-2xl border border-border-default bg-surface-elevated p-3 text-start transition hover:-translate-y-px hover:border-fuchsia-300 dark:hover:border-fuchsia-500/50 hover:shadow-sm motion-reduce:transform-none'

export function ToneTile({ tone, children }: { tone: CardTone; children: React.ReactNode }) {
  return <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${TONES[tone]}`}>{children}</span>
}

/** Folds a block away with a short height and opacity transition (an open block is as tall as its content). */
export const fold = (open: boolean) =>
  `grid motion-safe:transition-[grid-template-rows,opacity,visibility] motion-safe:duration-300 ${open ? 'grid-rows-[1fr] opacity-100' : 'invisible grid-rows-[0fr] opacity-0'}`
export const FOLD_INNER = '-mx-1 -mb-2 min-h-0 overflow-hidden px-1 pb-2'

export default function HomePrompts({ cards, onPick }: { cards: PromptCard[]; onPick: (prompt: string) => void }) {
  const t = useTranslations('admin.core')
  return (
    <div className="flex snap-x snap-mandatory scroll-px-3 max-md:scroll-px-4 gap-2.5 overflow-x-auto px-3 max-md:px-4 pb-1 [scrollbar-width:none] md:grid md:grid-cols-2 md:overflow-visible md:px-0 md:pb-0">
      {cards.map(c => {
        const Icon = ICONS[c.icon]
        // phone-controls: keep (two lines of text)
        return (
          <button key={c.id} type="button" onClick={() => onPick(c.prompt)} className={`${CARD} flex w-[78%] shrink-0 snap-start items-start gap-3 md:w-auto md:shrink`}>
            <ToneTile tone={c.tone}>
              <Icon className="h-4 w-4" aria-hidden="true" />
            </ToneTile>
            <span className="min-w-0">
              <span className="block truncate max-md:whitespace-normal text-sm font-medium text-foreground">{t(`home.prompts.title.${c.id}`, { count: c.count ?? 0 })}</span>
              <span className="block truncate text-xs text-foreground-muted">{t(`home.prompts.caption.${c.caption}`)}</span>
            </span>
          </button>
        )
      })}
    </div>
  )
}
