'use client'

import { useState, useRef } from 'react'
import { useTranslations } from 'next-intl'
import Popover from '@/components/ui/Popover'

interface Props {
  placeholder: string
  suggestions: string[]
  value: string
  onChange: (v: string) => void
}

export default function AccountSearch({ placeholder, suggestions, value, onChange }: Props) {
  const tc = useTranslations('common')
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  const filtered =
    value.trim().length > 0 ? suggestions.filter(s => s.toLowerCase().includes(value.toLowerCase())).slice(0, 8) : []

  return (
    <div ref={ref} className="relative w-full">
      <div className="relative">
        <svg
          className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-foreground-muted pointer-events-none"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor" aria-hidden="true">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
          />
        </svg>
        <input
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          value={value}
          onChange={e => {
            onChange(e.target.value)
            setOpen(true)
          }}
          onFocus={() => setOpen(true)}
          placeholder={placeholder}
          className="ui-input w-full ps-9 pe-8 py-2 max-md:h-control text-sm rounded-lg bg-surface-elevated border border-border-default text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-accent-500 transition-colors [&::-webkit-search-cancel-button]:appearance-none"
        />
        {value && (
          <button
            type="button"
            onClick={() => {
              onChange('')
              setOpen(false)
            }}
            aria-label={tc('actions.clear')}
            className="hit-44 absolute end-2.5 top-1/2 -translate-y-1/2 text-foreground-muted hover:text-foreground"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        )}
      </div>

      <Popover as="ul" open={open && filtered.length > 0} anchor={ref} placement="bottom-start" sameWidth onDismiss={() => setOpen(false)} className="ui-raised bg-surface-elevated border border-border-default rounded-lg shadow-lg overflow-hidden">
          {filtered.map((s, i) => (
            <li key={i}>
              <button
                type="button"
                onMouseDown={() => {
                  onChange(s)
                  setOpen(false)
                }}
                className="w-full text-start px-4 py-2.5 max-md:min-h-control text-sm text-foreground hover:bg-surface-secondary transition-colors flex items-center gap-2"
              >
                <svg
                  className="w-3.5 h-3.5 text-foreground-muted flex-shrink-0"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor" aria-hidden="true">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                  />
                </svg>
                <span className="truncate">{s}</span>
              </button>
            </li>
          ))}
      </Popover>
    </div>
  )
}
