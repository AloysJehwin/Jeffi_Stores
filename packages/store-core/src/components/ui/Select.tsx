'use client'

import { useState, useRef, useEffect, useCallback, useId, type AriaAttributes, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import Popover from '@/components/ui/Popover'
import { useTypeahead } from '@/hooks/useTypeahead'
import { Check, ChevronDown } from 'lucide-react'
import { OptionRow, SearchList, fold } from './SelectOptions'

// Shared Select / MultiSelect — trigger matches DatePicker (same height, border, radius, focus
// ring, dark tokens) and the popup portals through the same root so themed scopes style it.

export interface Option<T extends string | number> {
  value: T
  label: string
  disabled?: boolean
  hint?: string
  /** After the label, in the trigger too, where it is never cut: a dialling code. */
  suffix?: string
  /** Stands for the label in a narrow trigger; a screen reader still hears the label. */
  short?: string
  /** More words the search finds it by: a code, an English name. */
  search?: string
  /** The label's language (BCP 47), so it is read in its own voice. */
  lang?: string
}

interface BaseProps {
  placeholder?: string
  disabled?: boolean
  className?: string
  triggerClassName?: string
  size?: 'sm' | 'md'
  'aria-label'?: string
}

export interface SelectProps<T extends string | number> extends BaseProps {
  value: T
  onChange: (v: T) => void
  options: Option<T>[]
  /** The value and chevron take the trigger's text colour (a trigger on a dark bar). */
  inheritColor?: boolean
  /** Before the value in the trigger, such as an icon and the setting's name (a row of a "…" menu). */
  prefix?: ReactNode
  /** On the trigger, for a <label htmlFor>. */
  id?: string
  /** A search field on top of the list, for a long one. */
  searchable?: boolean
  /** A form with native checks is not sent while the choice is empty; the error shows below a w-full field. */
  required?: boolean
  /** What the browser may fill in here: text equal to a value or a label picks that option… */
  autoComplete?: string
  /** …and any other text the one this makes of it. */
  fromAutofill?: (text: string) => T | null | undefined
  'aria-describedby'?: string
  'aria-invalid'?: AriaAttributes['aria-invalid']
}

export interface MultiSelectProps<T extends string | number> extends BaseProps {
  value: T[]
  onChange: (v: T[]) => void
  options: Option<T>[]
}

/** A list of this many options or more gets `searchable`. */
export const SEARCH_FROM = 12

const SIZE_CLS = {
  sm: 'h-control px-3 text-sm',
  md: 'h-control px-4 text-sm',
} as const

function defaultTriggerCls(open: boolean, disabled: boolean | undefined, size: 'sm' | 'md') {
  return `w-full flex items-center justify-between text-start transition-colors ${SIZE_CLS[size]} rounded-lg border bg-surface focus:outline-none focus:ring-2 focus:ring-accent-500 dark:focus:ring-accent-400 ${
    open ? 'border-accent-500 ring-2 ring-accent-500 dark:ring-accent-400' : 'border-border-secondary hover:border-border-default'
  } ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`
}

function Chevron({ open, tone = 'text-foreground-muted' }: { open: boolean; tone?: string }) {
  return (
    <ChevronDown aria-hidden className={`w-4 h-4 ${tone} shrink-0 ms-2 transition-transform ${open ? 'rotate-180' : ''}`} />
  )
}

export default function Select<T extends string | number>({
  value,
  onChange,
  options,
  placeholder: placeholderProp,
  disabled,
  className = '',
  triggerClassName,
  size = 'md',
  'aria-label': ariaLabel,
  inheritColor = false,
  prefix,
  id,
  searchable = false,
  required,
  autoComplete,
  fromAutofill,
  'aria-describedby': describedBy,
  'aria-invalid': invalid,
}: SelectProps<T>) {
  const t = useTranslations('ui.select')
  const tc = useTranslations('common')
  const placeholder = placeholderProp ?? t('placeholder')
  const [open, setOpen] = useState(false)
  const [highlight, setHighlight] = useState(-1)
  const [typed, setTyped] = useState('')
  const [refused, setRefused] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const popupId = useId()

  const openList = useCallback(
    (fromKey = false, key = '') => {
      if (disabled) return
      const idx = options.findIndex(o => o.value === value)
      setHighlight(fromKey ? Math.max(idx, 0) : idx)
      setTyped(key)
      setOpen(true)
    },
    [disabled, options, value]
  )

  // Like a native select, the field has the focus again once its list closes.
  function close() {
    setOpen(false)
    triggerRef.current?.focus({ preventScroll: true })
  }

  function pick(opt: Option<T> | undefined) {
    if (!opt || opt.disabled) return
    close()
    onChange(opt.value)
  }

  const typeahead = useTypeahead(options, setHighlight)

  function onKey(e: React.KeyboardEvent) {
    if (disabled) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      if (open && highlight >= 0) pick(options[highlight])
      else openList(true)
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (!open) return openList(true)
      let i = highlight
      do i = Math.min(i + 1, options.length - 1)
      while (options[i]?.disabled && i < options.length - 1)
      setHighlight(i)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) return openList(true)
      let i = highlight
      do i = Math.max(i - 1, 0)
      while (options[i]?.disabled && i > 0)
      setHighlight(i)
    } else if (e.key === 'Home') {
      if (open) {
        e.preventDefault()
        setHighlight(options.findIndex(o => !o.disabled))
      }
    } else if (e.key === 'End') {
      if (open) {
        e.preventDefault()
        for (let i = options.length - 1; i >= 0; i--) if (!options[i].disabled) { setHighlight(i); break }
      }
    } else if (e.key === 'Escape') {
      if (!open) return
      // Closes only the list, not a dialog around the field, which may listen on the document as React itself does.
      e.preventDefault()
      e.stopPropagation()
      e.nativeEvent.stopImmediatePropagation()
      setOpen(false)
    } else if (e.key === 'Tab') {
      setOpen(false)
    } else if (open) {
      if (typeahead(e.key)) e.preventDefault()
    } else if (searchable && /^[\p{L}\p{N}+]$/u.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault()
      openList(true, e.key)
    }
  }

  useEffect(() => {
    if (!open || highlight < 0 || !listRef.current) return
    const el = listRef.current.children[highlight] as HTMLElement | undefined
    el?.scrollIntoView?.({ block: 'nearest' })
  }, [open, highlight])

  const selected = options.find(o => o.value === value)
  const missing = !!required && (!selected || value === '')
  const error = refused && missing
  const name = ariaLabel ?? triggerRef.current?.labels?.[0]?.textContent ?? undefined

  return (
    <div className={`relative ${className.includes('w-full') ? 'block' : 'inline-flex align-top'} ${className}`}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup={searchable ? 'dialog' : 'listbox'}
        aria-expanded={open}
        aria-controls={open ? popupId : undefined}
        aria-activedescendant={open && !searchable && highlight >= 0 ? `${popupId}-${highlight}` : undefined}
        aria-label={ariaLabel}
        aria-required={required || undefined}
        aria-invalid={error || invalid}
        aria-describedby={[describedBy, error && `${popupId}-error`].filter(Boolean).join(' ') || undefined}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={onKey}
        className={triggerClassName ? `${triggerClassName} ${open ? 'ring-2 ring-accent-500 dark:ring-accent-400' : ''}` : defaultTriggerCls(open, disabled, size)}
      >
        {prefix}
        <span
          title={selected?.label || placeholder}
          lang={selected?.lang}
          className={`truncate min-w-0 ${inheritColor ? (selected ? '' : 'opacity-70') : selected ? 'text-foreground' : 'text-foreground-muted'}`}
        >
          {selected?.short ? <><span aria-hidden>{selected.short}</span><span className="sr-only">{selected.label}</span></> : selected?.label || placeholder}
        </span>
        {selected?.suffix && <> <span className="ms-1 me-auto shrink-0">{selected.suffix}</span></>}
        <Chevron open={open} tone={inheritColor ? 'opacity-80' : undefined} />
      </button>
      {(required || autoComplete) && (
        // Browsers check and fill only fields of their own. This one stays empty: they leave a filled one alone.
        <input
          type="text"
          tabIndex={-1}
          aria-hidden="true"
          autoComplete={autoComplete ?? 'off'}
          disabled={disabled}
          required={missing}
          value=""
          onChange={e => {
            const text = e.target.value
            const same = options.find(o => [String(o.value), o.label].some(s => s && fold(s) === fold(text)))
            const v = same ? same.value : fromAutofill?.(text)
            const opt = options.find(o => o.value === v)
            if (opt && !opt.disabled) onChange(opt.value)
          }}
          onInvalid={e => {
            e.preventDefault()
            setRefused(true)
            triggerRef.current?.focus()
          }}
          className="sr-only start-0 top-0"
        />
      )}
      {error && (
        <p id={`${popupId}-error`} role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400">
          {tc('validation.required')}
        </p>
      )}

      <Popover
        open={open}
        anchor={triggerRef}
        placement="bottom-start"
        sameWidth="min"
        onDismiss={() => setOpen(false)}
        style={{ maxWidth: 'calc(100vw - 16px)', overflowY: searchable ? 'hidden' : undefined }}
        className={`ui-raised bg-surface-elevated border border-border-default rounded-xl shadow-lg overflow-hidden ${searchable ? 'flex w-72 flex-col' : ''}`}
        {...(searchable && { id: popupId, role: 'dialog', 'aria-label': name, fit: true, aboveKeyboard: true })}
      >
        {searchable ? (
          <SearchList id={`${popupId}-list`} options={options} value={value} label={name} typed={typed} onPick={pick} onLeave={close} />
        ) : (
          <ul ref={listRef} id={popupId} role="listbox" aria-label={name} className="max-h-[280px] max-md:max-h-[min(280px,calc(100dvh-1rem))] overflow-y-auto py-1">
            {options.map((opt, i) => (
              <OptionRow
                key={`${String(opt.value)}-${i}`}
                id={`${popupId}-${i}`}
                option={opt}
                selected={opt.value === value}
                highlighted={highlight === i}
                onHover={() => setHighlight(i)}
                onPick={() => pick(opt)}
              />
            ))}
          </ul>
        )}
      </Popover>
    </div>
  )
}

export function MultiSelect<T extends string | number>({
  value,
  onChange,
  options,
  placeholder: placeholderProp,
  disabled,
  className = '',
  triggerClassName,
  size = 'md',
  'aria-label': ariaLabel,
}: MultiSelectProps<T>) {
  const t = useTranslations('ui.select')
  const placeholder = placeholderProp ?? t('placeholder')
  const [open, setOpen] = useState(false)
  const [highlight, setHighlight] = useState(-1)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLUListElement>(null)

  function toggle(idx: number) {
    const opt = options[idx]
    if (!opt || opt.disabled) return
    const has = value.includes(opt.value)
    onChange(has ? value.filter(v => v !== opt.value) : [...value, opt.value])
  }

  const typeahead = useTypeahead(options, setHighlight)

  function onKey(e: React.KeyboardEvent) {
    if (disabled) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      if (open && highlight >= 0) toggle(highlight)
      else {
        setOpen(true)
        setHighlight(0)
      }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (!open) { setOpen(true); setHighlight(0); return }
      let i = highlight
      do i = Math.min(i + 1, options.length - 1)
      while (options[i]?.disabled && i < options.length - 1)
      setHighlight(i)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) { setOpen(true); setHighlight(0); return }
      let i = highlight
      do i = Math.max(i - 1, 0)
      while (options[i]?.disabled && i > 0)
      setHighlight(i)
    } else if (e.key === 'Home') {
      if (open) {
        e.preventDefault()
        setHighlight(options.findIndex(o => !o.disabled))
      }
    } else if (e.key === 'End') {
      if (open) {
        e.preventDefault()
        for (let i = options.length - 1; i >= 0; i--) if (!options[i].disabled) { setHighlight(i); break }
      }
    } else if (e.key === 'Escape') {
      if (!open) return
      e.preventDefault()
      e.stopPropagation()
      e.nativeEvent.stopImmediatePropagation()
      setOpen(false)
    } else if (e.key === 'Tab') {
      setOpen(false)
    } else if (open && typeahead(e.key)) {
      e.preventDefault()
    }
  }

  useEffect(() => {
    if (!open || highlight < 0 || !listRef.current) return
    const el = listRef.current.children[highlight] as HTMLElement | undefined
    el?.scrollIntoView?.({ block: 'nearest' })
  }, [open, highlight])

  const selected = value.map(v => options.find(o => o.value === v)).filter((o): o is Option<T> => !!o)

  return (
    <div className={`relative ${className.includes('w-full') ? 'block' : 'inline-flex align-top'} ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : setOpen(true))}
        onKeyDown={onKey}
        className={triggerClassName ? `${triggerClassName} ${open ? 'ring-2 ring-accent-500 dark:ring-accent-400' : ''}` : defaultTriggerCls(open, disabled, size)}
      >
        <span className="flex-1 min-w-0 flex flex-wrap gap-1 items-center">
          {selected.length === 0 && <span className="text-foreground-muted truncate">{placeholder}</span>}
          {selected.map(opt => (
            <span
              key={String(opt.value)}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-accent-50 dark:bg-accent-900/30 text-accent-700 dark:text-accent-300 text-xs"
            >
              {opt.label}
              <span
                role="button"
                tabIndex={-1}
                aria-label={t('removeOption', { label: opt.label })}
                onClick={e => {
                  e.stopPropagation()
                  if (disabled) return
                  onChange(value.filter(v => v !== opt.value))
                }}
                className="hover:text-accent-900 dark:hover:text-white cursor-pointer"
              >
                ×
              </span>
            </span>
          ))}
        </span>
        <Chevron open={open} />
      </button>

      <Popover
        open={open}
        anchor={triggerRef}
        placement="bottom-start"
        sameWidth="min"
        onDismiss={() => setOpen(false)}
        style={{ maxWidth: 'calc(100vw - 16px)' }}
        className="bg-surface-elevated border border-border-default rounded-xl shadow-lg overflow-hidden"
      >
            <ul ref={listRef} role="listbox" aria-label={ariaLabel} aria-multiselectable className="max-h-[280px] max-md:max-h-[min(280px,calc(100dvh-1rem))] overflow-y-auto py-1">
              {options.map((opt, i) => {
                const sel = value.includes(opt.value)
                return (
                  <li
                    key={`${String(opt.value)}-${i}`}
                    role="option"
                    aria-selected={sel}
                    aria-disabled={opt.disabled || undefined}
                    data-highlighted={highlight === i || undefined}
                    onMouseEnter={() => setHighlight(i)}
                    onClick={() => toggle(i)}
                    className={`px-4 py-2 max-md:py-3 text-sm flex items-start gap-2 ${
                      opt.disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
                    } ${highlight === i && !opt.disabled ? 'bg-accent-50 dark:bg-accent-900/20' : ''}`}
                  >
                    <span
                      className={`mt-0.5 w-4 h-4 shrink-0 rounded border flex items-center justify-center ${
                        sel ? 'bg-accent-500 border-accent-500 text-white' : 'border-border-default bg-surface'
                      }`}
                      aria-hidden
                    >
                      {sel && (
                        <Check aria-hidden className="w-3 h-3" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span lang={opt.lang} className={`block truncate ${sel ? 'font-medium text-foreground' : 'text-foreground-secondary'}`}>{opt.label}</span>
                      {opt.hint && <span className="block text-[10px] text-foreground-muted truncate">{opt.hint}</span>}
                    </span>
                  </li>
                )
              })}
        </ul>
      </Popover>
    </div>
  )
}
