'use client'

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslations } from 'next-intl'
import { Check, Search } from 'lucide-react'
import type { Option } from './Select'

// The inside of ui/Select's popup: its rows, and the list with a search field for long ones.

interface OptionRowProps<T extends string | number> {
  id: string
  option: Option<T>
  selected: boolean
  highlighted: boolean
  /** Long labels go on to a second line instead of being shortened. */
  wrap?: boolean
  onHover: () => void
  onPick: () => void
}

export function OptionRow<T extends string | number>({ id, option, selected, highlighted, wrap, onHover, onPick }: OptionRowProps<T>) {
  return (
    <li
      id={id}
      role="option"
      aria-selected={selected}
      aria-disabled={option.disabled || undefined}
      data-highlighted={highlighted || undefined}
      // Not mouseenter: rows changing under a resting mouse would take Enter from what was typed.
      onMouseMove={onHover}
      onClick={onPick}
      className={`px-4 py-2 max-md:py-3 text-sm flex items-start justify-between gap-2 ${
        option.disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
      } ${highlighted && !option.disabled ? 'bg-accent-50 dark:bg-accent-900/20 text-accent-700 dark:text-accent-300' : 'text-foreground-secondary'} ${
        selected ? 'font-semibold text-accent-600 dark:text-accent-400' : ''
      }`}
    >
      <span className="min-w-0">
        <span lang={option.lang} className={`block ${wrap ? 'break-words' : 'truncate'}`}>{option.label}</span>
        {option.hint && <span className="block text-[10px] text-foreground-muted truncate">{option.hint}</span>}
      </span>
      {option.suffix && <> <span className="ms-auto shrink-0 font-normal text-foreground-muted">{option.suffix}</span></>}
      {selected && <Check aria-hidden className="w-4 h-4 text-accent-500 shrink-0 mt-0.5" />}
    </li>
  )
}

/** For comparing: case, accents, a plus sign and the marks around a left-to-right number do not count. */
export const fold = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f\u2066-\u2069+]/g, '').toLowerCase().trim()

/** The options `query` finds: the label itself, then a code or another name of it ("uk"), then beginnings and whole words,
 *  then words that begin so, then the rest. Never the empty choice. */
export function matching<T extends string | number>(options: Option<T>[], query: string): Option<T>[] {
  const q = fold(query)
  if (!q) return options
  const wordsOf = (...parts: (string | undefined)[]) => fold(parts.filter(Boolean).join(' ')).split(/[\s(),-]+/)
  const found: Option<T>[][] = [[], [], [], [], []]
  for (const o of options) {
    if (o.value === '') continue
    const label = fold(o.label)
    const names = wordsOf(o.suffix, o.search)
    const words = [...wordsOf(o.label, o.hint), ...names]
    if (label === q) found[0].push(o)
    else if (names.includes(q)) found[1].push(o)
    else if (label.startsWith(q) || words.includes(q)) found[2].push(o)
    else if (words.some(w => w.startsWith(q))) found[3].push(o)
    else if (fold([o.label, o.suffix, o.hint, o.search].filter(Boolean).join(' ')).includes(q)) found[4].push(o)
  }
  return found.flat()
}

interface SearchListProps<T extends string | number> {
  id: string
  options: Option<T>[]
  value: T
  label?: string
  /** Typed on the closed select, which opened it. */
  typed?: string
  onPick: (option: Option<T>) => void
  /** Tab. */
  onLeave: () => void
}

/** A search field over the options it finds. Mounted anew each time the popup opens. */
export function SearchList<T extends string | number>({ id, options, value, label, typed = '', onPick, onLeave }: SearchListProps<T>) {
  const tc = useTranslations('common')
  const [query, setQuery] = useState(typed)
  const [highlight, setHighlight] = useState(() => (typed ? 0 : Math.max(options.findIndex(o => o.value === value), 0)))
  const fieldRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const found = useMemo(() => matching(options, query), [options, query])
  const active = found[highlight] ? `${id}-${highlight}` : undefined

  // On a touch screen the list takes the focus, so the keyboard comes up only once the field is tapped.
  useEffect(() => {
    const touch = !typed && window.matchMedia?.('(pointer: coarse)').matches
    ;(touch ? listRef : fieldRef).current?.focus({ preventScroll: true })
    // The next letter goes after the one typed.
    if (typed) fieldRef.current?.setSelectionRange(typed.length, typed.length)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    listRef.current?.children[highlight]?.scrollIntoView?.({ block: 'nearest' })
  }, [highlight, query])

  const pick = (option: Option<T> | undefined) => option && !option.disabled && onPick(option)

  // Escape is the Popover's.
  function onKey(e: KeyboardEvent) {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Enter' || (e.key === ' ' && e.target === listRef.current)) {
      e.preventDefault()
      pick(found[highlight])
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const by = e.key === 'ArrowDown' ? 1 : -1
      let i = highlight + by
      while (found[i]?.disabled) i += by
      if (found[i]) setHighlight(i)
    } else if (e.key === 'Tab') {
      onLeave()
    } else if (e.key.length === 1) {
      fieldRef.current?.focus()
    }
  }

  return (
    <div onKeyDown={onKey} className="flex min-h-0 flex-col">
      <label className="relative block shrink-0 border-b border-border-default p-2">
        <Search aria-hidden className="pointer-events-none absolute start-4 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" />
        <input
          ref={fieldRef}
          type="search"
          value={query}
          onChange={e => {
            setQuery(e.target.value)
            setHighlight(0)
          }}
          placeholder={tc('actions.search')}
          aria-label={tc('actions.search')}
          aria-autocomplete="list"
          aria-controls={id}
          aria-activedescendant={active}
          autoComplete="off"
          spellCheck={false}
          className="ui-input h-control w-full rounded-lg border border-border-secondary bg-surface ps-8 pe-2 text-sm text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500 dark:focus:ring-accent-400"
        />
      </label>
      {/* One height however few are found, so above its trigger the field stays where it is. */}
      <div className="h-[280px] min-h-0 overflow-y-auto overscroll-contain">
        <p role="status" className={`px-4 text-sm text-foreground-muted ${found.length ? '' : 'py-3'}`}>
          {found.length ? null : tc('empty.noResults')}
        </p>
        <ul
          ref={listRef}
          id={id}
          role="listbox"
          aria-label={label}
          aria-activedescendant={active}
          tabIndex={-1}
          // A press on a row leaves the focus, and with it the keyboard, where it is.
          onMouseDown={e => e.preventDefault()}
          className="py-1 focus:outline-none"
        >
          {found.map((o, i) => (
            <OptionRow
              key={o.value}
              id={`${id}-${i}`}
              option={o}
              selected={o.value === value}
              highlighted={highlight === i}
              wrap
              onHover={() => setHighlight(i)}
              onPick={() => pick(o)}
            />
          ))}
        </ul>
      </div>
    </div>
  )
}
