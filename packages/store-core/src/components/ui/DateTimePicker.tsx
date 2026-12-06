'use client'

import { useState, useRef, useEffect, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { useLocale, useTranslations } from 'next-intl'
import { DATE_FORMAT, formatDate } from '@jeffi/i18n'
import { portalRoot } from '@/lib/shared/portal-root'

interface DateTimePickerProps {
  value: string
  onChange: (val: string) => void
  name?: string
  disabled?: boolean
  min?: string
  max?: string
  className?: string
  placeholder?: string
  /** Trigger size, matching AdminSelect: xs / sm for dense panes, md (default) for forms. */
  size?: 'xs' | 'sm' | 'md'
}

const MONTH_INDEXES = Array.from({ length: 12 }, (_, i) => i)
const DAY_INDEXES = Array.from({ length: 7 }, (_, i) => i)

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

function dateLabel(year: number, month: number, day: number, locale: string): string {
  if (locale !== 'en') return formatDate(Date.UTC(year, month, day), locale, DATE_FORMAT, 'UTC')
  return `${String(day).padStart(2, '0')} ${monthName(month, locale, 'short')} ${year}`
}

function parseDT(val: string): { year: number; month: number; day: number; hour: number; minute: number } | null {
  if (!val) return null
  const [datePart, timePart = '00:00'] = val.split('T')
  const [y, m, d] = datePart.split('-').map(Number)
  const [h, min] = timePart.split(':').map(Number)
  if ([y, m, d, h, min].some(isNaN)) return null
  return { year: y, month: m - 1, day: d, hour: h, minute: min }
}

function toDTStr(year: number, month: number, day: number, hour: number, minute: number): string {
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}

function toDateStr(year: number, month: number, day: number) {
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function daysInMonth(year: number, month: number) {
  return new Date(year, month + 1, 0).getDate()
}

function fmtDisplay(val: string, locale: string): string {
  const p = parseDT(val)
  if (!p) return ''
  return `${dateLabel(p.year, p.month, p.day, locale)}, ${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`
}

const HOUR_OPTIONS = Array.from({ length: 24 }, (_, i) => i)
const MINUTE_OPTIONS = [0, 15, 30, 45]

export default function DateTimePicker({
  value,
  onChange,
  name,
  disabled,
  min,
  max,
  className = '',
  placeholder,
  size = 'md',
}: DateTimePickerProps) {
  const t = useTranslations('ui.datePicker')
  const tc = useTranslations('common')
  const locale = useLocale()
  const parsed = parseDT(value)
  const today = new Date()

  const [open, setOpen] = useState(false)
  const [viewYear, setViewYear] = useState(parsed?.year ?? today.getFullYear())
  const [viewMonth, setViewMonth] = useState(parsed?.month ?? today.getMonth())
  const [selDate, setSelDate] = useState<{ year: number; month: number; day: number } | null>(
    parsed ? { year: parsed.year, month: parsed.month, day: parsed.day } : null
  )
  const [selHour, setSelHour] = useState(parsed?.hour ?? 0)
  const [selMinute, setSelMinute] = useState(parsed?.minute ?? 0)
  const [mode, setMode] = useState<'day' | 'month' | 'year' | 'time'>('day')
  const containerRef = useRef<HTMLDivElement>(null)
  const popupRef = useRef<HTMLDivElement>(null)
  const [popupPos, setPopupPos] = useState<{ top: number; left: number } | null>(null)

  useEffect(() => {
    if (!open) return
    function onDown(e: MouseEvent) {
      const t = e.target as Node
      if (
        containerRef.current &&
        !containerRef.current.contains(t) &&
        popupRef.current &&
        !popupRef.current.contains(t)
      ) {
        setOpen(false)
        setMode('day')
      }
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  useEffect(() => {
    if (!open) return
    function reposition() {
      if (!containerRef.current) return
      const rect = containerRef.current.getBoundingClientRect()
      const margin = 8
      const vw = window.innerWidth
      const vh = window.innerHeight
      // Phones get a wider, taller popup (44px cells); keep these in step with its max-md classes.
      const phone = vw < 768
      const popupW = phone ? Math.min(332, vw - 2 * margin) : 288
      const popupH = phone ? 425 : 360
      let left = phone ? Math.max(margin, rect.left) : rect.left
      if (left + popupW + margin > vw) left = Math.max(margin, vw - popupW - margin)
      let top = rect.bottom + 4
      if (top + popupH + margin > vh) {
        top = rect.top - popupH - 4 > margin ? rect.top - popupH - 4 : Math.max(margin, vh - popupH - margin)
      }
      setPopupPos({ top, left })
    }
    reposition()
    window.addEventListener('resize', reposition)
    window.addEventListener('scroll', reposition, true)
    return () => {
      window.removeEventListener('resize', reposition)
      window.removeEventListener('scroll', reposition, true)
    }
  }, [open])

  const openPicker = useCallback(() => {
    if (disabled) return
    const p = parseDT(value)
    if (p) {
      setViewYear(p.year)
      setViewMonth(p.month)
      setSelDate({ year: p.year, month: p.month, day: p.day })
      setSelHour(p.hour)
      setSelMinute(p.minute)
    }
    setMode('day')
    setOpen(true)
  }, [disabled, value])

  function selectDay(day: number) {
    const d = { year: viewYear, month: viewMonth, day }
    setSelDate(d)
    setMode('time')
  }

  function confirmTime() {
    if (!selDate) return
    const str = toDTStr(selDate.year, selDate.month, selDate.day, selHour, selMinute)
    onChange(str)
    setOpen(false)
    setMode('day')
  }

  function clearValue() {
    onChange('')
    setSelDate(null)
    setOpen(false)
    setMode('day')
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

  const firstDay = new Date(viewYear, viewMonth, 1).getDay()
  const totalDays = daysInMonth(viewYear, viewMonth)
  const cells: (number | null)[] = Array(firstDay).fill(null)
  for (let d = 1; d <= totalDays; d++) cells.push(d)
  while (cells.length % 7 !== 0) cells.push(null)

  const yearStart = Math.floor(viewYear / 12) * 12
  const years = Array.from({ length: 12 }, (_, i) => yearStart + i)

  function isDayDisabled(day: number): boolean {
    const str = toDateStr(viewYear, viewMonth, day)
    if (min && str < min.slice(0, 10)) return true
    if (max && str > max.slice(0, 10)) return true
    return false
  }

  const displayVal = fmtDisplay(value, locale)

  return (
    <div ref={containerRef} className={`relative inline-block ${className}`}>
      {name && <input type="hidden" name={name} value={value} />}

      <button
        type="button"
        disabled={disabled}
        onClick={openPicker}
        className={`w-full flex items-center justify-between ${size === 'xs' ? 'field-xs gap-1 rounded' : size === 'sm' ? 'field-sm gap-2 rounded-lg' : 'h-control px-3 rounded-lg text-sm'} border bg-surface-secondary transition-colors focus:outline-none focus:ring-2 focus:ring-accent-500 dark:focus:ring-accent-400 ${
          open
            ? 'border-accent-500 ring-2 ring-accent-500 dark:ring-accent-400'
            : 'border-border-default hover:border-border-secondary'
        } ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
      >
        <span className={`truncate ${displayVal ? 'text-foreground' : 'text-foreground-muted'}`}>{displayVal || (placeholder ?? t('selectDateTime'))}</span>
        <svg
          className={`${size === 'md' ? 'w-4 h-4 ml-2' : 'w-3 h-3 ml-1'} text-foreground-muted shrink-0`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.5}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 9v7.5"
          />
        </svg>
      </button>

      {open &&
        typeof document !== 'undefined' &&
        popupPos &&
        createPortal(
          <div
            ref={popupRef}
            style={{ position: 'fixed', top: popupPos.top, left: popupPos.left }}
            data-datepicker-popup
            className="z-[9999] w-72 max-md:w-[min(332px,calc(100vw-1rem))] max-md:max-h-[calc(100dvh-1rem)] max-md:overflow-y-auto bg-surface-elevated border border-border-default rounded-xl shadow-lg p-3 select-none"
          >
            {mode === 'day' && (
              <>
                <div className="flex items-center justify-between mb-3">
                  <button
                    type="button"
                    onClick={prevMonth}
                    className="p-1 max-md:relative max-md:hit-44 rounded-lg hover:bg-surface-secondary text-foreground-secondary hover:text-foreground transition-colors"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                    </svg>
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
                    className="p-1 max-md:relative max-md:hit-44 rounded-lg hover:bg-surface-secondary text-foreground-secondary hover:text-foreground transition-colors"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                    </svg>
                  </button>
                </div>
                <div className="grid grid-cols-7 mb-1">
                  {DAY_INDEXES.map(d => (
                    <div key={d} className="text-center text-xs font-medium text-foreground-muted py-1">
                      {dayName(d, locale)}
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-7 gap-y-0.5">
                  {cells.map((d, i) => {
                    if (!d) return <div key={i} />
                    const str = toDateStr(viewYear, viewMonth, d)
                    const isSelected = selDate && str === toDateStr(selDate.year, selDate.month, selDate.day)
                    const isToday = str === toDateStr(today.getFullYear(), today.getMonth(), today.getDate())
                    const dis = isDayDisabled(d)
                    return (
                      <button
                        key={i}
                        type="button"
                        disabled={dis}
                        onClick={() => selectDay(d)}
                        className={`w-8 h-8 max-md:w-full max-md:h-11 mx-auto rounded-lg text-xs font-medium transition-colors ${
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
                {value && (
                  <div className="mt-2 pt-2 border-t border-border-default text-right">
                    <button
                      type="button"
                      onClick={clearValue}
                      className="max-md:min-h-11 max-md:px-4 text-xs text-red-500 hover:text-red-600 font-medium transition-colors"
                    >
                      {tc('actions.clear')}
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
                    className="p-1 max-md:relative max-md:hit-44 rounded-lg hover:bg-surface-secondary text-foreground-secondary hover:text-foreground transition-colors"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                    </svg>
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
                    className="p-1 max-md:relative max-md:hit-44 rounded-lg hover:bg-surface-secondary text-foreground-secondary hover:text-foreground transition-colors"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                    </svg>
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {MONTH_INDEXES.map(m => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        setViewMonth(m)
                        setMode('day')
                      }}
                      className={`py-1.5 max-md:min-h-11 rounded-lg text-xs font-medium transition-colors ${
                        m === viewMonth ? 'bg-accent-500 text-white' : 'text-foreground hover:bg-surface-secondary'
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
                    className="p-1 max-md:relative max-md:hit-44 rounded-lg hover:bg-surface-secondary text-foreground-secondary hover:text-foreground transition-colors"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                    </svg>
                  </button>
                  <span className="text-sm font-semibold text-foreground">
                    {yearStart}–{yearStart + 11}
                  </span>
                  <button
                    type="button"
                    onClick={() => setViewYear(y => y + 12)}
                    className="p-1 max-md:relative max-md:hit-44 rounded-lg hover:bg-surface-secondary text-foreground-secondary hover:text-foreground transition-colors"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                    </svg>
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {years.map(y => (
                    <button
                      key={y}
                      type="button"
                      onClick={() => {
                        setViewYear(y)
                        setMode('month')
                      }}
                      className={`py-1.5 max-md:min-h-11 rounded-lg text-xs font-medium transition-colors ${
                        y === (parseDT(value)?.year ?? -1)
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

            {mode === 'time' && selDate && (
              <>
                <p className="text-xs font-semibold text-foreground-muted uppercase tracking-wide mb-3">
                  {dateLabel(selDate.year, selDate.month, selDate.day, locale)}
                </p>
                <div className="grid grid-cols-2 gap-3 mb-4">
                  <div>
                    <p className="text-xs text-foreground-muted mb-1.5">{t('hour')}</p>
                    <div className="h-40 max-md:h-48 overflow-y-auto rounded-lg border border-border-default bg-surface-secondary p-1 space-y-0.5 scrollbar-thin">
                      {HOUR_OPTIONS.map(h => (
                        <button
                          key={h}
                          type="button"
                          onClick={() => setSelHour(h)}
                          className={`w-full text-center py-1 max-md:min-h-11 rounded-md text-sm font-medium transition-colors ${
                            selHour === h ? 'bg-accent-500 text-white' : 'text-foreground hover:bg-surface-elevated'
                          }`}
                        >
                          {String(h).padStart(2, '0')}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="text-xs text-foreground-muted mb-1.5">{t('minute')}</p>
                    <div className="rounded-lg border border-border-default bg-surface-secondary p-1 space-y-0.5">
                      {MINUTE_OPTIONS.map(m => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setSelMinute(m)}
                          className={`w-full text-center py-1.5 max-md:min-h-11 rounded-md text-sm font-medium transition-colors ${
                            selMinute === m ? 'bg-accent-500 text-white' : 'text-foreground hover:bg-surface-elevated'
                          }`}
                        >
                          :{String(m).padStart(2, '0')}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMode('day')}
                    className="flex-1 py-1.5 max-md:min-h-11 rounded-lg border border-border-default text-sm text-foreground-secondary hover:bg-surface-secondary transition-colors"
                  >
                    ← {tc('actions.back')}
                  </button>
                  <button
                    type="button"
                    onClick={confirmTime}
                    className="flex-1 py-1.5 max-md:min-h-11 rounded-lg bg-accent-500 hover:bg-accent-600 text-white text-sm font-semibold transition-colors"
                  >
                    {tc('actions.confirm')}
                  </button>
                </div>
              </>
            )}
          </div>,
          portalRoot()
        )}
    </div>
  )
}
