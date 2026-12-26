'use client'

import { useId, useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Search, X } from 'lucide-react'
import type { IssueCard } from '@/lib/tasks/types'
import { TextInput } from '@/components/admin/kit'
import { TypeIcon } from '../ui'

const MAX_HITS = 8

/** The search field with its matches attached below: typing filters the view, a match opens that issue. */
export default function IssueSearch({ value, onChange, cards, onPick, placeholder }: { value: string; onChange: (q: string) => void; cards: IssueCard[]; onPick: (key: string) => void; placeholder: string }) {
  const t = useTranslations('admin.tasks')
  const listId = useId()
  const [open, setOpen] = useState(false)
  const [hi, setHi] = useState(0)
  const needle = value.trim().toLowerCase()
  const hits = useMemo(
    () => (needle ? cards.filter(c => c.key.toLowerCase().includes(needle) || c.title.toLowerCase().includes(needle)).slice(0, MAX_HITS) : []),
    [cards, needle]
  )
  const shown = open && !!needle
  const pick = (c: IssueCard) => {
    setOpen(false)
    onPick(c.key)
  }

  return (
    <div className="relative w-full sm:w-64">
      <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" aria-hidden />
      <TextInput
        role="combobox"
        aria-label={placeholder}
        aria-expanded={shown}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={shown && hits[hi] ? `${listId}-${hi}` : undefined}
        value={value}
        placeholder={placeholder}
        onChange={e => {
          onChange(e.target.value)
          setOpen(true)
          setHi(0)
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={e => {
          if (e.key === 'ArrowDown' && hits.length) {
            e.preventDefault()
            setOpen(true)
            setHi(i => (i + 1) % hits.length)
          } else if (e.key === 'ArrowUp' && hits.length) {
            e.preventDefault()
            setHi(i => (i - 1 + hits.length) % hits.length)
          } else if (e.key === 'Enter' && shown && hits[hi]) {
            e.preventDefault()
            pick(hits[hi])
          } else if (e.key === 'Escape') {
            if (shown) setOpen(false)
            else onChange('')
          }
        }}
        className="ps-9 pe-8 max-md:pe-11"
      />
      {value && (
        <button
          type="button"
          aria-label={t('board.search.clear')}
          onClick={() => onChange('')}
          className="absolute end-1 max-md:end-0 top-1/2 flex h-7 max-md:h-control w-7 max-md:w-control -translate-y-1/2 items-center justify-center rounded-md text-foreground-muted hover:bg-surface-secondary hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
      {shown && (
        <ul id={listId} role="listbox" aria-label={t('board.search.matches')} className="absolute start-0 end-0 top-full z-30 mt-1 max-h-80 overflow-y-auto rounded-xl border border-border-default bg-surface-elevated p-1 shadow-lg">
          {hits.map((c, i) => (
            <li
              key={c.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === hi}
              // Keep focus in the field so the pick lands before the blur closes the list.
              onMouseDown={e => e.preventDefault()}
              onMouseEnter={() => setHi(i)}
              onClick={() => pick(c)}
              className={`flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm ${i === hi ? 'bg-surface-secondary' : ''}`}
            >
              <TypeIcon type={c.type} className="h-3.5 w-3.5" />
              <span className="shrink-0 font-mono text-xs text-foreground-muted">{c.key}</span>
              <span className="min-w-0 truncate text-foreground">{c.title}</span>
            </li>
          ))}
          {!hits.length && <li className="px-2 py-1.5 text-xs text-foreground-muted">{t('board.search.none')}</li>}
        </ul>
      )}
    </div>
  )
}
