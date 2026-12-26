'use client'

import { useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import SearchField from '../../../tasks/_components/issue/SearchField'

export interface MatchHit {
  id: string
  label: string
  sublabel?: string | null
}

const link = 'relative hit-44 text-xs font-medium text-accent-600 hover:underline disabled:opacity-50 dark:text-accent-400'

interface Props<T extends MatchHit> {
  matched: boolean
  /** Null: the viewer may not search these. */
  find: ((q: string) => Promise<T[]>) | null
  findLabel: string
  changeLabel: string
  onPick: (hit: T) => Promise<unknown>
  onRemove: () => Promise<unknown>
  children: ReactNode
}

/** What an enquiry was matched with, and a search to put another in its place. */
export default function MatchControl<T extends MatchHit>({ matched, find, findLabel, changeLabel, onPick, onRemove, children }: Props<T>) {
  const t = useTranslations('admin.customers')
  const tc = useTranslations('common')
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  const run = async (what: () => Promise<unknown>) => {
    setBusy(true)
    await what()
    setBusy(false)
    setOpen(false)
  }

  return (
    <div className="space-y-3">
      {children}
      {open && find && (
        <SearchField<T>
          label={findLabel}
          autoFocus
          load={find}
          keyOf={h => h.id}
          render={h => (
            <span className="min-w-0">
              <span className="block truncate text-foreground">{h.label}</span>
              {h.sublabel && <span className="block truncate text-xs text-foreground-muted">{h.sublabel}</span>}
            </span>
          )}
          onPick={h => void run(() => onPick(h))}
          onEscape={() => setOpen(false)}
          emptyText={t('enquiries.match.noHit')}
        />
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {find && (
          <button type="button" className={link} disabled={busy} onClick={() => setOpen(o => !o)}>
            {open ? tc('actions.cancel') : changeLabel}
          </button>
        )}
        {matched && (
          <button type="button" className={link} disabled={busy} onClick={() => void run(onRemove)}>
            {tc('actions.remove')}
          </button>
        )}
      </div>
    </div>
  )
}
