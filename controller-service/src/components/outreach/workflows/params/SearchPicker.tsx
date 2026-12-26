'use client'

import { useId, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { X } from 'lucide-react'
import { TextInput } from '@/components/admin/kit/form'
import Popover from '@/components/ui/Popover'

export interface PickOption {
  value: string
  label: string
  hint?: string
}

/** A field with its dropdown attached: type to filter, pick to set. The chosen label shows while it is not focused. */
export function SearchPicker({ value, options, onChange, placeholder, label, disabled, clearable }: {
  value: string
  options: PickOption[]
  onChange: (v: string) => void
  placeholder?: string
  label: string
  disabled?: boolean
  clearable?: boolean
}) {
  const t = useTranslations('controller.workflows')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const listId = useId()
  const box = useRef<HTMLDivElement>(null)
  const chosen = options.find(o => o.value === value)
  const shown = open ? q : chosen?.label ?? (value ? t('params.notAvailable', { value }) : '')
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return needle ? options.filter(o => o.label.toLowerCase().includes(needle) || o.value.toLowerCase().includes(needle)) : options
  }, [options, q])
  return (
    <div ref={box} className="relative">
      <TextInput
        aria-label={label}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        className={clearable && value ? 'pe-8' : ''}
        placeholder={placeholder ?? t('params.search')}
        disabled={disabled}
        value={shown}
        onFocus={() => {
          setQ('')
          setOpen(true)
        }}
        onChange={e => setQ(e.target.value)}
        onBlur={() => setOpen(false)}
      />
      {clearable && value && !disabled && (
        <button type="button" aria-label={t('params.clear', { label })} className="absolute end-2 top-1/2 -translate-y-1/2 text-foreground-muted hover:text-foreground" onMouseDown={e => e.preventDefault()} onClick={() => onChange('')}>
          <X size={14} />
        </button>
      )}
      <Popover as="ul" open={open} anchor={box} placement="bottom-start" sameWidth id={listId} role="listbox" className="max-h-52 overflow-auto rounded-lg border border-border-default bg-surface-elevated py-1 shadow-lg">
          {list.length === 0 && <li className="px-3 py-2 text-xs text-foreground-muted">{t('params.nothingMatches')}</li>}
          {list.map(o => (
            <li key={o.value} role="option" aria-selected={o.value === value}>
              <button
                type="button"
                className={`block w-full break-words px-3 py-2 max-md:min-h-control text-start text-sm hover:bg-surface-secondary ${o.value === value ? 'font-medium text-foreground' : 'text-foreground-secondary'}`}
                onMouseDown={e => e.preventDefault()}
                onClick={() => {
                  onChange(o.value)
                  setOpen(false)
                }}
              >
                {o.label}
                {o.hint && <span className="ms-2 text-xs text-foreground-muted">{o.hint}</span>}
              </button>
            </li>
          ))}
      </Popover>
    </div>
  )
}

export default SearchPicker
