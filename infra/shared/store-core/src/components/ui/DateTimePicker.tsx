'use client'

import { useState, useRef, useCallback } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { DATE_FORMAT, calendarWeek, formatDate } from '@jeffi/i18n'
import Popover from '@/components/ui/Popover'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react'

interface DateTimePickerProps {
  value: string
  onChange: (val: string) => void
  name?: string
  disabled?: boolean
  /** 'YYYY-MM-DD', or with 'THH:MM' to limit the hours of that day too. */
  min?: string
  max?: string
  /** The time of day an empty field offers, 'HH:MM'. */
  defaultTime?: string
  className?: string
  placeholder?: string
  /** Trigger size, matching AdminSelect: xs / sm for dense panes, md (default) for forms. */
  size?: 'xs' | 'sm' | 'md'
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
const QUARTERS = HOUR_OPTIONS.flatMap(hour => MINUTE_OPTIONS.map(minute => ({ hour, minute })))

type Day = { year: number; month: number; day: number }

export default function DateTimePicker({
  value,
  onChange,
  name,
  disabled,
  min,
  max,
  defaultTime = '00:00',
  className = '',
  placeholder,
  size = 'md',
}: DateTimePickerProps) {
  const t = useTranslations('ui.datePicker')
  const tc = useTranslations('common')
  const locale = useLocale()
  const week = calendarWeek(useStoreConfig().region?.country)
  const parsed = parseDT(value)
  const today = new Date()

  const [open, setOpen] = useState(false)
  const [viewYear, setViewYear] = useState(parsed?.year ?? today.getFullYear())
  const [viewMonth, setViewMonth] = useState(parsed?.month ?? today.getMonth())
  const [selDate, setSelDate] = useState<Day | null>(
    parsed ? { year: parsed.year, month: parsed.month, day: parsed.day } : null
  )
  const [firstHour, firstMinute] = defaultTime.split(':').map(Number)
  const [selHour, setSelHour] = useState(parsed?.hour ?? firstHour)
  const [selMinute, setSelMinute] = useState(parsed?.minute ?? firstMinute)
  const [mode, setMode] = useState<'day' | 'month' | 'year' | 'time'>('day')
  const containerRef = useRef<HTMLDivElement>(null)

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

  const isOut = (d: Day, hour: number, minute: number) => {
    const at = toDTStr(d.year, d.month, d.day, hour, minute)
    const [from, to] = [min?.slice(0, 16), max?.slice(0, 16)]
    return (!!from && at.slice(0, from.length) < from) || (!!to && at.slice(0, to.length) > to)
  }

  /** The time asked for, or the nearest quarter of that day inside min and max. */
  function fit(d: Day, hour: number, minute: number) {
    const far = (q: { hour: number; minute: number }) => Math.abs((q.hour - hour) * 60 + q.minute - minute)
    return isOut(d, hour, minute)
      ? (QUARTERS.filter(q => !isOut(d, q.hour, q.minute)).sort((a, b) => far(a) - far(b))[0] ?? { hour, minute })
      : { hour, minute }
  }

  function pickTime(d: Day, hour: number, minute: number) {
    const time = fit(d, hour, minute)
    setSelHour(time.hour)
    setSelMinute(time.minute)
    return time
  }

  function selectDay(day: number) {
    const d = { year: viewYear, month: viewMonth, day }
    const time = pickTime(d, selHour, selMinute)
    setSelDate(d)
    setMode('time')
    // A field that holds a time takes the day at once, at that time of day: a form saved before "Confirm" keeps it.
    if (parsed) onChange(toDTStr(d.year, d.month, d.day, time.hour, time.minute))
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

  const firstDay = week.indexOf(new Date(viewYear, viewMonth, 1).getDay())
  const totalDays = daysInMonth(viewYear, viewMonth)
  const cells: (number | null)[] = Array(firstDay).fill(null)
  for (let d = 1; d <= totalDays; d++) cells.push(d)
  while (cells.length % 7 !== 0) cells.push(null)

  const yearStart = Math.floor(viewYear / 12) * 12
  const years = Array.from({ length: 12 }, (_, i) => yearStart + i)

  const isDayDisabled = (day: number) => QUARTERS.every(q => isOut({ year: viewYear, month: viewMonth, day }, q.hour, q.minute))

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
        <Calendar aria-hidden className={`${size === 'md' ? 'w-4 h-4 ms-2' : 'w-3 h-3 ms-1'} text-foreground-muted shrink-0`} />
      </button>

      <Popover
        open={open}
        anchor={containerRef}
        placement="bottom-start"
        onDismiss={() => {
          setOpen(false)
          setMode('day')
        }}
        data-datepicker-popup=""
        className="w-72 max-md:w-[min(332px,calc(100vw-1rem))] max-md:max-h-[calc(100dvh-1rem)] max-md:overflow-y-auto bg-surface-elevated border border-border-default rounded-xl shadow-lg p-3 select-none"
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
                    const isSelected = selDate && str === toDateStr(selDate.year, selDate.month, selDate.day)
                    const isToday = str === toDateStr(today.getFullYear(), today.getMonth(), today.getDate())
                    const dis = isDayDisabled(d)
                    return (
                      <button
                        key={i}
                        type="button"
                        disabled={dis}
                        onClick={() => selectDay(d)}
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
                {value && (
                  <div className="mt-2 pt-2 border-t border-border-default text-end">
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
                      onClick={() => {
                        setViewMonth(m)
                        setMode('day')
                      }}
                      className={`py-1.5 max-md:min-h-control rounded-lg text-xs font-medium transition-colors ${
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
                      onClick={() => {
                        setViewYear(y)
                        setMode('month')
                      }}
                      className={`py-1.5 max-md:min-h-control rounded-lg text-xs font-medium transition-colors ${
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
                          disabled={MINUTE_OPTIONS.every(m => isOut(selDate, h, m))}
                          onClick={() => pickTime(selDate, h, selMinute)}
                          className={`w-full text-center py-1 max-md:min-h-control rounded-md text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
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
                          disabled={isOut(selDate, selHour, m)}
                          onClick={() => setSelMinute(m)}
                          className={`w-full text-center py-1.5 max-md:min-h-control rounded-md text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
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
                    className="flex-1 py-1.5 max-md:min-h-control rounded-lg border border-border-default text-sm text-foreground-secondary hover:bg-surface-secondary transition-colors"
                  >
                    <span aria-hidden className="inline-block rtl:-scale-x-100">←</span> {tc('actions.back')}
                  </button>
                  <button
                    type="button"
                    onClick={confirmTime}
                    className="flex-1 py-1.5 max-md:min-h-control rounded-lg bg-accent-500 hover:bg-accent-600 text-white text-sm font-semibold transition-colors"
                  >
                    {tc('actions.confirm')}
                  </button>
                </div>
              </>
            )}
      </Popover>
    </div>
  )
}
