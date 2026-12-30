'use client'

import { useEffect, useId, useRef, useState, type InputHTMLAttributes, type KeyboardEvent } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import Popover from '@/components/ui/Popover'

// A text field with suggestions attached: the list narrows while you type, and any other text may stay.
// Looks and works like ui/Select, which is the one for fixed choices.

type FieldProps = Pick<InputHTMLAttributes<HTMLInputElement>, 'id' | 'name' | 'placeholder' | 'maxLength' | 'disabled' | 'required' | 'aria-label' | 'aria-describedby'>

export interface SuggestInputProps extends FieldProps {
  value: string
  onChange: (v: string) => void
  suggestions: readonly string[]
  className?: string
  /** The field's classes instead of the default look, to match the fields beside it. */
  inputClassName?: string
}

const fieldCls =
  'w-full h-control ps-4 text-sm rounded-lg border border-border-secondary bg-surface text-foreground placeholder:text-foreground-muted transition-colors hover:border-border-default focus:outline-none focus:ring-2 focus:ring-accent-500 dark:focus:ring-accent-400 disabled:opacity-50 disabled:cursor-not-allowed'

export default function SuggestInput({ value, onChange, suggestions, className = '', inputClassName = fieldCls, id, disabled, ...rest }: SuggestInputProps) {
  const auto = useId()
  const field = id ?? auto
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const [open, setOpen] = useState(false)
  // Only text typed since the list opened narrows it: a filled field still offers everything.
  const [typed, setTyped] = useState(false)
  const [highlight, setHighlight] = useState(-1)

  const query = typed ? value.trim().toLowerCase() : ''
  const list = suggestions.filter(s => s.toLowerCase().includes(query))
  const shown = open && !disabled && list.length > 0

  function openList(fromKey = false) {
    if (disabled) return
    const idx = suggestions.indexOf(value)
    setHighlight(fromKey ? Math.max(idx, 0) : idx)
    setTyped(false)
    setOpen(true)
  }

  function pick(s: string) {
    onChange(s)
    setOpen(false)
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!shown) return openList(true)
      setHighlight(e.key === 'ArrowDown' ? Math.min(highlight + 1, list.length - 1) : Math.max(highlight - 1, 0))
    } else if (e.key === 'Enter' && shown) {
      const s = list[highlight]
      if (s === undefined) return setOpen(false)
      e.preventDefault()
      pick(s)
    } else if (e.key === 'Escape' && shown) {
      // Closes the list, not a dialog around it.
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
    } else if (e.key === 'Tab') {
      setOpen(false)
    }
  }

  useEffect(() => {
    if (shown && highlight >= 0) listRef.current?.children[highlight]?.scrollIntoView?.({ block: 'nearest' })
  }, [shown, highlight])

  return (
    <div className={`relative ${className}`}>
      <input
        {...rest}
        ref={inputRef}
        id={field}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-haspopup="listbox"
        aria-expanded={shown}
        aria-controls={shown ? `${field}-list` : undefined}
        aria-activedescendant={shown && highlight >= 0 ? `${field}-option-${highlight}` : undefined}
        autoComplete="off"
        disabled={disabled}
        value={value}
        onChange={e => {
          onChange(e.target.value)
          setTyped(true)
          setHighlight(-1)
          setOpen(true)
        }}
        // Not on focus: a dialog puts it on its first field.
        onClick={() => !shown && openList()}
        onKeyDown={onKey}
        // A phone's keyboard put away leaves the list up.
        onBlur={e => (!shown || e.relatedTarget) && setOpen(false)}
        className={`${inputClassName} pe-9`}
      />
      {suggestions.length > 0 && (
        <ChevronDown aria-hidden className={`pointer-events-none absolute end-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted transition-transform ${shown ? 'rotate-180' : ''} ${disabled ? 'opacity-50' : ''}`} />
      )}
      <Popover
        open={shown}
        anchor={inputRef}
        placement="bottom-start"
        sameWidth="min"
        aboveKeyboard
        onDismiss={() => setOpen(false)}
        style={{ maxWidth: 'calc(100vw - 16px)' }}
        className="bg-surface-elevated border border-border-default rounded-xl shadow-lg overflow-hidden"
      >
        {/* On phones four rows: the keyboard leaves half the screen. */}
        <ul
          ref={listRef}
          id={`${field}-list`}
          role="listbox"
          aria-label={rest['aria-label'] ?? inputRef.current?.labels?.[0]?.textContent ?? undefined}
          onMouseDown={e => e.preventDefault()}
          className="max-h-[280px] max-md:max-h-44 overflow-y-auto py-1"
        >
          {list.map((s, i) => (
            <li
              key={s}
              id={`${field}-option-${i}`}
              role="option"
              aria-selected={s === value}
              data-highlighted={highlight === i || undefined}
              // Not mouseenter: a list opening under a resting mouse would take Enter from the typed text.
              onMouseMove={() => setHighlight(i)}
              onClick={() => pick(s)}
              className={`px-4 py-2 max-md:py-3 text-sm flex items-start justify-between gap-2 cursor-pointer ${
                highlight === i ? 'bg-accent-50 dark:bg-accent-900/20 text-accent-700 dark:text-accent-300' : 'text-foreground-secondary'
              } ${s === value ? 'font-semibold text-accent-600 dark:text-accent-400' : ''}`}
            >
              <span className="min-w-0 truncate">{s}</span>
              {s === value && <Check aria-hidden className="w-4 h-4 text-accent-500 shrink-0 mt-0.5" />}
            </li>
          ))}
        </ul>
      </Popover>
    </div>
  )
}
