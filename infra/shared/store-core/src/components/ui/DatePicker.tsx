'use client'

import { useState, useRef, useEffect, useCallback, useId } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { DATE_FORMAT, calendarWeek, dateHint, formatDate } from '@jeffi/i18n'
import Popover from '@/components/ui/Popover'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react'

interface DatePickerProps {
  value: string
  onChange: (val: string) => void
  disabled?: boolean
  min?: string
  max?: string
  className?: string
  placeholder?: string
  /** While empty, shows how a date is written ("TT.MM.JJJJ") instead of "Select date". */
  showFormat?: boolean
  /** Replaces the trigger's default border/padding/background classes, to match the surrounding form. */
  triggerClassName?: string
  /** Shows Clear (sets '') and Today under the month grid. */
  clearable?: boolean
  /** Trigger size, matching AdminSelect: xs / sm for dense panes, md (default) for forms. */
  size?: 'xs' | 'sm' | 'md'
  /** On the trigger, for a <label htmlFor>. */
  id?: string
  'aria-label'?: string
  'aria-describedby'?: string
}

const MONTH_INDEXES = Array.from({ length: 12 }, (_, i) => i)

// Calendar names in the page's language. English short names are the first letters ("Sep", not Intl's "Sept").
function monthName(month: number, locale: string, width: 'long' | 'short' = 'long'): string {
  const cut = width === 'short' && locale === 'en'
  const name = formatDate(Date.UTC(2023, month, 15), locale, { month: cut ? 'long' : width }, 'UTC')
  return cut ? name.slice(0, 3) : name
}

// 1 January 2023 was a Sunday.
function dayName(day: number, locale: string): string {
  const date = Date.UTC(2023, 0, 1 + day)
  return locale === 'en'
    ? formatDate(date, locale, { weekday: 'long' }, 'UTC').slice(0, 2)
    : formatDate(date, locale, { weekday: 'narrow' }, 'UTC')
}

function parseDateVal(val: string): { year: number; month: number; day: number } | null {
  if (!val) return null
  const parts = val.split('-')
  if (parts.length !== 3) return null
  const year = parseInt(parts[0], 10)
  const month = parseInt(parts[1], 10) - 1
  const day = parseInt(parts[2], 10)
  if (isNaN(year) || isNaN(month) || isNaN(day)) return null
  return { year, month, day }
}

function toDateStr(year: number, month: number, day: number): string {
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function daysInMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate()
}

function ymdOf(d: Date): string {
  return toDateStr(d.getFullYear(), d.getMonth(), d.getDate())
}

function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
}

/** A YYYY-MM-DD date as the picker shows it ("26 Oct 2026"), so text beside a picker can match it. */
export function formatDisplay(val: string, locale = 'en'): string {
  const p = parseDateVal(val)
  if (!p) return ''
  if (locale !== 'en') return formatDate(Date.UTC(p.year, p.month, p.day), locale, DATE_FORMAT, 'UTC')
  return `${String(p.day).padStart(2, '0')} ${monthName(p.month, locale, 'short')} ${p.year}`
}

export default function DatePicker({
  value,
  onChange,
  disabled,
  min,
  max,
  className = '',
  placeholder,
  showFormat,
  triggerClassName,
  clearable,
  size = 'md',
  id,
  'aria-label': ariaLabel,
  'aria-describedby': describedBy,
}: DatePickerProps) {
  const t = useTranslations('ui.datePicker')
  const tc = useTranslations('common')
  const locale = useLocale()
  const week = calendarWeek(useStoreConfig().region?.country)
  const parsed = parseDateVal(value)
  const today = new Date()

  const [open, setOpen] = useState(false)
  const [viewYear, setViewYear] = useState(parsed?.year ?? today.getFullYear())
  const [viewMonth, setViewMonth] = useState(parsed?.month ?? today.getMonth())
  const [mode, setMode] = useState<'day' | 'month' | 'year'>('day')
  const containerRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popupRef = useRef<HTMLElement>(null)
  const shownId = useId()
  // Keyboard: the day that holds focus in the grid (roving tabindex); set when the grid should take focus.
  const [focusDay, setFocusDay] = useState<string | null>(null)
  const pullFocus = useRef(false)

  const clamp = useCallback((ymd: string) => (min && ymd < min ? min : max && ymd > max ? max : ymd), [min, max])

  const openPicker = useCallback(() => {
    if (disabled) return
    const start = clamp(parseDateVal(value) ? value : ymdOf(new Date()))
    const p = parseDateVal(start)!
    setViewYear(p.year)
    setViewMonth(p.month)
    setFocusDay(start)
    pullFocus.current = true
    setMode('day')
    setOpen(true)
  }, [disabled, value, clamp])

  const close = useCallback((refocus: boolean) => {
    setOpen(false)
    setMode('day')
    if (refocus) triggerRef.current?.focus()
  }, [])

  // Focus into the grid on open and on arrow keys, not when the month buttons are clicked.
  useEffect(() => {
    if (!open || mode !== 'day' || !pullFocus.current || !focusDay) return
    const el = popupRef.current?.querySelector<HTMLButtonElement>(`[data-day="${focusDay}"]`)
    if (el) {
      el.focus()
      pullFocus.current = false
    }
  }, [open, mode, focusDay, viewYear, viewMonth])

  // Tabbing out of the calendar closes it.
  useEffect(() => {
    if (!open) return
    function onFocusIn(e: FocusEvent) {
      const t = e.target as Node
      if (containerRef.current?.contains(t) || popupRef.current?.contains(t)) return
      setOpen(false)
      setMode('day')
    }
    document.addEventListener('focusin', onFocusIn)
    return () => document.removeEventListener('focusin', onFocusIn)
  }, [open])

  function onDayKey(e: React.KeyboardEvent, day: number) {
    const cur = new Date(viewYear, viewMonth, day)
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }
    let next: Date
    if (e.key in step) next = addDays(cur, step[e.key])
    else if (e.key === 'Home') next = addDays(cur, -week.indexOf(cur.getDay()))
    else if (e.key === 'End') next = addDays(cur, 6 - week.indexOf(cur.getDay()))
    else if (e.key === 'PageUp' || e.key === 'PageDown') {
      const m = viewMonth + (e.key === 'PageUp' ? -1 : 1)
      next = new Date(viewYear, m, Math.min(day, daysInMonth(viewYear, m)))
    } else return
    e.preventDefault()
    const ymd = clamp(ymdOf(next))
    const p = parseDateVal(ymd)!
    setViewYear(p.year)
    setViewMonth(p.month)
    setFocusDay(ymd)
    pullFocus.current = true
  }

  function selectDay(day: number) {
    const str = toDateStr(viewYear, viewMonth, day)
    if (min && str < min) return
    if (max && str > max) return
    onChange(str)
    close(true)
  }

  function prevMonth() {
    if (viewMonth === 0) {
      setViewMonth(11)
      setViewYear(y => y - 1)
    } else setViewMonth(m => m - 1)
  }

  function nextMonth() {
    if (viewMonth === 11) {
      setViewMonth(0)
      setViewYear(y => y + 1)
    } else setViewMonth(m => m + 1)
  }

  function selectMonth(m: number) {
    setViewMonth(m)
    setMode('day')
  }

  function selectYear(y: number) {
    setViewYear(y)
    setMode('month')
  }

  const firstDay = week.indexOf(new Date(viewYear, viewMonth, 1).getDay())
  const totalDays = daysInMonth(viewYear, viewMonth)
  const cells: (number | null)[] = Array(firstDay).fill(null)
  for (let d = 1; d <= totalDays; d++) cells.push(d)
  while (cells.length % 7 !== 0) cells.push(null)

  const yearStart = Math.floor(viewYear / 12) * 12
  const years = Array.from({ length: 12 }, (_, i) => yearStart + i)

  function isDayDisabled(d: number): boolean {
    const str = toDateStr(viewYear, viewMonth, d)
    if (min && str < min) return true
    if (max && str > max) return true
    return false
  }

  const displayVal = formatDisplay(value, locale)
  // The one day the Tab key reaches: the focused day, else the chosen one, else the first that can be picked.
  const inView = (ymd: string | null) => {
    const p = ymd ? parseDateVal(ymd) : null
    return !!p && p.year === viewYear && p.month === viewMonth && !isDayDisabled(p.day)
  }
  const firstOpen = cells.find(d => d && !isDayDisabled(d))
  const tabDay = inView(focusDay) ? focusDay : inView(value) ? value : firstOpen ? toDateStr(viewYear, viewMonth, firstOpen) : null

  return (
    <div ref={containerRef} className={`relative ${className.includes('w-full') ? 'block' : 'inline-flex align-top'} ${className}`}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        onClick={() => (open ? close(false) : openPicker())}
        aria-label={ariaLabel}
        // A label takes the place of the button's own words, so the date shown describes it.
        aria-describedby={[describedBy, (id || ariaLabel) && shownId].filter(Boolean).join(' ') || undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-datepicker-trigger
        className={`w-full flex items-center justify-between text-start ${size === 'md' ? 'text-sm' : ''} transition-colors ${
          triggerClassName ? `${triggerClassName} ${open ? 'ring-2 ring-accent-400' : ''}` :
          `${size === 'xs' ? 'field-xs gap-1 rounded' : size === 'sm' ? 'field-sm gap-2 rounded-lg' : 'h-control px-4 rounded-lg max-md:text-[16px]'} border bg-surface focus:outline-none focus:ring-2 focus:ring-accent-500 dark:focus:ring-accent-400 ${
            open ? 'border-accent-500 ring-2 ring-accent-500 dark:ring-accent-400' : 'border-border-secondary hover:border-border-default'
          }`
        } ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
      >
        <span id={shownId} className={`whitespace-nowrap ${displayVal ? 'text-foreground' : 'text-foreground-muted'}`}>
          {displayVal || (placeholder ?? (showFormat ? dateHint(locale) : t('selectDate')))}
        </span>
        <Calendar aria-hidden className={`${size === 'md' ? 'w-4 h-4 ms-2' : 'w-3 h-3 ms-1'} text-foreground-muted shrink-0`} />
      </button>

      <Popover
        ref={popupRef}
        open={open}
        anchor={containerRef}
        placement="bottom-start"
        onDismiss={() => {
          setOpen(false)
          setMode('day')
        }}
        data-datepicker-popup=""
        role="dialog"
        aria-label={ariaLabel ?? t('chooseDate')}
        onKeyDown={e => {
          if (e.key !== 'Escape') return
          e.stopPropagation()
          close(true)
        }}
        className="w-64 max-md:w-[min(332px,calc(100vw-1rem))] max-md:max-h-[calc(100dvh-1rem)] max-md:overflow-y-auto bg-surface-elevated border border-border-default rounded-xl shadow-lg p-3 select-none"
      >
            {mode === 'day' && (
              <>
                <div className="flex items-center justify-between mb-3">
                  <button
                    type="button"
                    onClick={prevMonth}
                    aria-label={t('previousMonth')}
                    className="p-1 max-md:relative max-md:hit-44 rounded-lg hover:bg-surface-secondary text-foreground-secondary hover:text-foreground transition-colors"
                  >
                    <ChevronLeft aria-hidden className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('month')}
                    className="max-md:relative max-md:hit-44 text-sm font-semibold text-foreground hover:text-accent-500 transition-colors"
                  >
                    {formatDate(Date.UTC(viewYear, viewMonth, 15), locale, { month: 'long', year: 'numeric' }, 'UTC')}
                  </button>
                  <button
                    type="button"
                    onClick={nextMonth}
                    aria-label={t('nextMonth')}
                    className="p-1 max-md:relative max-md:hit-44 rounded-lg hover:bg-surface-secondary text-foreground-secondary hover:text-foreground transition-colors"
                  >
                    <ChevronRight aria-hidden className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-7 mb-1">
                  {week.map(d => (
                    <div key={d} className="text-center text-xs font-medium text-foreground-muted py-1">
                      {dayName(d, locale)}
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-7 gap-y-0.5">
                  {cells.map((d, i) => {
                    if (!d) return <div key={i} />
                    const str = toDateStr(viewYear, viewMonth, d)
                    const isSelected = str === value
                    const isToday = str === toDateStr(today.getFullYear(), today.getMonth(), today.getDate())
                    const dis = isDayDisabled(d)
                    return (
                      <button
                        key={i}
                        type="button"
                        disabled={dis}
                        onClick={() => selectDay(d)}
                        onKeyDown={e => onDayKey(e, d)}
                        tabIndex={str === tabDay ? 0 : -1}
                        data-day={str}
                        aria-pressed={isSelected}
                        data-selected={isSelected || undefined}
                        data-today={isToday || undefined}
                        className={`w-8 h-8 max-md:w-full max-md:h-control mx-auto rounded-lg text-xs font-medium transition-colors ${
                          isSelected
                            ? 'bg-accent-500 text-white'
                            : isToday
                              ? 'border border-accent-500 text-accent-500 hover:bg-accent-50 dark:hover:bg-accent-900/20'
                              : dis
                                ? 'text-foreground-muted opacity-40 cursor-not-allowed'
                                : 'text-foreground hover:bg-surface-secondary'
                        }`}
                      >
                        {d}
                      </button>
                    )
                  })}
                </div>
                {clearable && (
                  <div className="mt-2 flex items-center justify-between border-t border-border-default pt-2">
                    <button type="button" disabled={!value} onClick={() => { onChange(''); close(true) }}
                      className="px-2 py-1 max-md:min-h-control max-md:px-4 rounded-lg text-xs font-medium text-foreground-secondary hover:bg-surface-secondary disabled:opacity-40">
                      {tc('actions.clear')}
                    </button>
                    <button type="button" onClick={() => {
                      const t = toDateStr(today.getFullYear(), today.getMonth(), today.getDate())
                      if ((min && t < min) || (max && t > max)) return
                      onChange(t); close(true)
                    }} className="px-2 py-1 max-md:min-h-control max-md:px-4 rounded-lg text-xs font-semibold text-foreground hover:bg-surface-secondary">
                      {t('today')}
                    </button>
                  </div>
                )}
              </>
            )}

            {mode === 'month' && (
              <>
                <div className="flex items-center justify-between mb-3">
                  <button
                    type="button"
                    onClick={() => setViewYear(y => y - 1)}
                    aria-label={t('previousYear')}
                    className="p-1 max-md:relative max-md:hit-44 rounded-lg hover:bg-surface-secondary text-foreground-secondary hover:text-foreground transition-colors"
                  >
                    <ChevronLeft aria-hidden className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('year')}
                    className="max-md:relative max-md:hit-44 text-sm font-semibold text-foreground hover:text-accent-500 transition-colors"
                  >
                    {viewYear}
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewYear(y => y + 1)}
                    aria-label={t('nextYear')}
                    className="p-1 max-md:relative max-md:hit-44 rounded-lg hover:bg-surface-secondary text-foreground-secondary hover:text-foreground transition-colors"
                  >
                    <ChevronRight aria-hidden className="w-4 h-4" />
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {MONTH_INDEXES.map(m => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => selectMonth(m)}
                      className={`py-1.5 max-md:min-h-control rounded-lg text-xs font-medium transition-colors ${
                        m === viewMonth && viewYear === (parseDateVal(value)?.year ?? -1)
                          ? 'bg-accent-500 text-white'
                          : 'text-foreground hover:bg-surface-secondary'
                      }`}
                    >
                      {monthName(m, locale, 'short')}
                    </button>
                  ))}
                </div>
              </>
            )}

            {mode === 'year' && (
              <>
                <div className="flex items-center justify-between mb-3">
                  <button
                    type="button"
                    onClick={() => setViewYear(y => y - 12)}
                    aria-label={t('earlierYears')}
                    className="p-1 max-md:relative max-md:hit-44 rounded-lg hover:bg-surface-secondary text-foreground-secondary hover:text-foreground transition-colors"
                  >
                    <ChevronLeft aria-hidden className="w-4 h-4" />
                  </button>
                  <span className="text-sm font-semibold text-foreground">
                    {yearStart}–{yearStart + 11}
                  </span>
                  <button
                    type="button"
                    onClick={() => setViewYear(y => y + 12)}
                    aria-label={t('laterYears')}
                    className="p-1 max-md:relative max-md:hit-44 rounded-lg hover:bg-surface-secondary text-foreground-secondary hover:text-foreground transition-colors"
                  >
                    <ChevronRight aria-hidden className="w-4 h-4" />
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {years.map(y => (
                    <button
                      key={y}
                      type="button"
                      onClick={() => selectYear(y)}
                      className={`py-1.5 max-md:min-h-control rounded-lg text-xs font-medium transition-colors ${
                        y === (parseDateVal(value)?.year ?? -1)
                          ? 'bg-accent-500 text-white'
                          : 'text-foreground hover:bg-surface-secondary'
                      }`}
                    >
                      {y}
                    </button>
                  ))}
                </div>
              </>
            )}
      </Popover>
    </div>
  )
}
