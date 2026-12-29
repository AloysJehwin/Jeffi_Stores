import { DEFAULT_CURRENCY, TIME_ZONE, currencyDigits, currencySymbol, formatDate, fromZonedWallTime, numberTagFor, zonedParts } from '@jeffi/i18n'
import type { ColumnType, ExportColumn } from './types'

// Cell values per column type. Spreadsheets get typed values (numbers, dates) and plain CSV text;
// PDF and PPTX get display text (the currency's sign and grouping, "27 Nov 2026"). Dates are shown in the store's zone.
// Every helper takes the store's currency and zone; without them India's, so Indian files stay byte for byte the same.

/** The store's currency and time zone, which the pipeline reads for the request's tenant. */
export interface CellFormat {
  currency: string
  timeZone: string
}

export const DEFAULT_CELLS: CellFormat = Object.freeze({ currency: DEFAULT_CURRENCY, timeZone: TIME_ZONE })

const NUMERIC: ColumnType[] = ['number', 'int', 'money', 'charge', 'percent']

export const isNumeric = (t: ColumnType | undefined) => !!t && NUMERIC.includes(t)

/** The currency an amount is in: the store's, except for what Jeffi charges it. */
export const currencyOf = (t: ColumnType | undefined, cells: CellFormat) => (t === 'charge' ? DEFAULT_CURRENCY : cells.currency)

export function toNumber(v: unknown): number | null {
  if (v == null || v === '') return null
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v === 'bigint') return Number(v)
  const n = Number(String(v).replace(/,/g, ''))
  return Number.isFinite(n) ? n : null
}

export function toDate(v: unknown, timeZone: string = TIME_ZONE): Date | null {
  if (v == null || v === '') return null
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v
  const s = String(v).trim()
  // Zone-less text (entity exports print the store's wall-clock time) is read in the store's zone.
  const wall = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2})(:\d{2})?)?$/.exec(s)
  const d = wall ? wallTime(timeZone, wall[1], wall[2] ?? '00:00', wall[3] ? Number(wall[3].slice(1)) : 0) : new Date(s)
  return Number.isNaN(d.getTime()) ? null : d
}

// India's clock has stood at UTC+5:30 since 1945: its rows keep the fixed offset they were always read with.
const INDIA_OFFSET = 5.5 * 3600_000

// The zone's wall clock at `ms`, to the minute, read as if it were UTC.
function wallOf(tz: string, ms: number): number {
  const p = zonedParts(tz, new Date(ms))
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute)
}

// Offsets by zone and hour, so a long export works each one out once.
const offsets = new Map<string, number>()

function remember(key: string, offset: number): number {
  if (offsets.size > 20_000) offsets.clear()
  offsets.set(key, offset)
  return offset
}

/** The instant the zone's clock reads `day hm:sec`, daylight saving included. */
function wallTime(tz: string, day: string, hm: string, sec: number): Date {
  const wall = Date.parse(`${day}T${hm}:00Z`)
  if (Number.isNaN(wall) || sec > 59) return new Date(NaN)
  if (tz === TIME_ZONE) return new Date(wall - INDIA_OFFSET + sec * 1000)
  const key = `w ${tz} ${day} ${hm.slice(0, 2)}`
  const offset = offsets.get(key) ?? remember(key, wall - fromZonedWallTime(tz, `${day}T${hm}`).getTime())
  return new Date(wall - offset + sec * 1000)
}

/** How far the zone's clock is ahead of UTC at `d`, cached per quarter hour (clocks change on the quarter). */
function offsetAt(tz: string, d: Date): number {
  if (tz === TIME_ZONE) return INDIA_OFFSET
  const ms = d.getTime()
  const key = `i ${tz} ${Math.floor(ms / 900_000)}`
  return offsets.get(key) ?? remember(key, wallOf(tz, ms) - Math.floor(ms / 60_000) * 60_000)
}

// One formatter per zone: building one per cell made long exports slow.
const dateFormats = new Map<string, Intl.DateTimeFormat>()
function dateFormat(kind: 'ymd' | 'hm', timeZone: string): Intl.DateTimeFormat {
  const key = `${kind} ${timeZone}`
  let f = dateFormats.get(key)
  if (!f) {
    f = kind === 'ymd' ? new Intl.DateTimeFormat('en-CA', { timeZone }) : new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hour12: false })
    dateFormats.set(key, f)
  }
  return f
}
const ymd = (d: Date, timeZone: string) => dateFormat('ymd', timeZone).format(d)
const hm = (d: Date, timeZone: string) => dateFormat('hm', timeZone).format(d)

function plain(v: unknown): string {
  if (v == null) return ''
  if (typeof v === 'boolean') return v ? 'Yes' : 'No'
  if (Array.isArray(v)) return v.map(plain).filter(Boolean).join(', ')
  if (v instanceof Date) return v.toISOString()
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v)
}

/** CSV cell text: machine-friendly (money at the currency's decimals, ISO dates in the store's zone), no grouping. */
export function csvText(v: unknown, type: ColumnType = 'text', cells: CellFormat = DEFAULT_CELLS): string {
  if (v == null || v === '') return ''
  switch (type) {
    case 'money':
    case 'charge': {
      const n = toNumber(v)
      return n == null ? plain(v) : n.toFixed(currencyDigits(currencyOf(type, cells)))
    }
    case 'int': {
      const n = toNumber(v)
      return n == null ? plain(v) : String(Math.round(n))
    }
    case 'number':
    case 'percent': {
      const n = toNumber(v)
      return n == null ? plain(v) : String(Math.round(n * 10000) / 10000)
    }
    case 'date': {
      const d = toDate(v, cells.timeZone)
      return d ? ymd(d, cells.timeZone) : plain(v)
    }
    case 'datetime': {
      const d = toDate(v, cells.timeZone)
      return d ? `${ymd(d, cells.timeZone)} ${hm(d, cells.timeZone)}` : plain(v)
    }
    case 'bool':
      return v === true || v === 't' || v === 'true' ? 'Yes' : v === false || v === 'f' || v === 'false' ? 'No' : plain(v)
    default:
      return plain(v)
  }
}

// Amounts and counts group as the currency's own pages do (Indian lakhs for rupees); the sign goes in front, with a
// space when it is a code ("CHF 12.50").
const numberFormats = new Map<string, Intl.NumberFormat>()
function grouped(currency: string, fixed: number | null): Intl.NumberFormat {
  const key = `${currency} ${fixed}`
  let f = numberFormats.get(key)
  if (!f) {
    const digits = fixed == null ? { maximumFractionDigits: 2 } : { minimumFractionDigits: fixed, maximumFractionDigits: fixed }
    f = new Intl.NumberFormat(numberTagFor(currency, 'en'), digits)
    numberFormats.set(key, f)
  }
  return f
}

/** "12,34,567" for rupees, "1,234,567" elsewhere: counts in the export's own lines. */
export const countText = (n: number, cells: CellFormat = DEFAULT_CELLS) => grouped(cells.currency, null).format(n)

const DAY_FORMAT: Intl.DateTimeFormatOptions = { day: '2-digit', month: 'short', year: 'numeric' }

/** Display text for PDF and PPTX. */
export function displayText(v: unknown, type: ColumnType = 'text', cells: CellFormat = DEFAULT_CELLS): string {
  if (v == null || v === '') return ''
  switch (type) {
    case 'money':
    case 'charge': {
      const n = toNumber(v)
      if (n == null) return plain(v)
      const currency = currencyOf(type, cells)
      const sign = currencySymbol(currency)
      return `${sign}${/[A-Za-z]$/.test(sign) ? ' ' : ''}${grouped(currency, currencyDigits(currency)).format(n)}`
    }
    case 'int':
    case 'number': {
      const n = toNumber(v)
      return n == null ? plain(v) : grouped(cells.currency, null).format(n)
    }
    case 'percent': {
      const n = toNumber(v)
      return n == null ? plain(v) : `${grouped(cells.currency, null).format(n)}%`
    }
    case 'date': {
      const d = toDate(v, cells.timeZone)
      return d ? formatDate(d, 'en', DAY_FORMAT, cells.timeZone) : plain(v)
    }
    case 'datetime': {
      const d = toDate(v, cells.timeZone)
      return d ? `${formatDate(d, 'en', DAY_FORMAT, cells.timeZone)} ${hm(d, cells.timeZone)}` : plain(v)
    }
    default:
      return csvText(v, type, cells)
  }
}

/** Typed cell for Excel: numbers as numbers, dates as Date (shown in the store's zone), text otherwise. */
export function xlsxValue(v: unknown, type: ColumnType = 'text', cells: CellFormat = DEFAULT_CELLS): string | number | Date | null {
  if (v == null || v === '') return null
  if (isNumeric(type)) return toNumber(v) ?? plain(v)
  if (type === 'date' || type === 'datetime') {
    const d = toDate(v, cells.timeZone)
    if (!d) return plain(v)
    // Excel has no zones: shift so the sheet shows the store's wall clock.
    return new Date(d.getTime() + offsetAt(cells.timeZone, d))
  }
  if (type === 'bool') return csvText(v, type, cells)
  return plain(v)
}

export const XLSX_NUMFMT: Partial<Record<ColumnType, string>> = {
  money: '#,##0.00',
  charge: '#,##0.00',
  number: '#,##0.##',
  int: '#,##0',
  percent: '0.##"%"',
  date: 'dd-mmm-yyyy',
  datetime: 'dd-mmm-yyyy hh:mm',
}

// "0.##" keeps its point when no decimal follows ("7.", "18.%"), so a whole number gets a format without one.
const WHOLE_NUMFMT: Partial<Record<ColumnType, string>> = { number: '#,##0', percent: '0"%"' }

/** Whether a sheet that shows two decimals has none to show; it rounds on 15 digits. */
export const showsWhole = (n: number) => Math.round(Number((n * 100).toPrecision(15))) % 100 === 0

/** The sheet format of a column, or of one cell when its value is given: money without decimals for a currency that has none
 *  (yen, won). Abroad Jeffi's charges carry the rupee sign, since the sheet's other amounts are in the store's currency. */
export function xlsxNumFmt(type: ColumnType | undefined, cells: CellFormat = DEFAULT_CELLS, value?: unknown): string | undefined {
  if (!type) return undefined
  if (typeof value === 'number' && WHOLE_NUMFMT[type] && showsWhole(value)) return WHOLE_NUMFMT[type]
  if (type === 'charge' && cells.currency !== DEFAULT_CURRENCY) return `"${currencySymbol(DEFAULT_CURRENCY)}"${XLSX_NUMFMT.charge}`
  return type === 'money' && currencyDigits(cells.currency) === 0 ? XLSX_NUMFMT.int : XLSX_NUMFMT[type]
}

/** Running totals for the columns that declare `total`. */
export class Totals {
  private sums = new Map<string, number>()
  private counts = new Map<string, number>()
  rows = 0
  constructor(private cols: ExportColumn[]) {}

  add(row: Record<string, unknown>) {
    this.rows++
    for (const c of this.cols) {
      if (!c.total) continue
      const v = row[c.key]
      if (c.total === 'count') {
        if (v != null && v !== '') this.counts.set(c.key, (this.counts.get(c.key) ?? 0) + 1)
        continue
      }
      const n = toNumber(v)
      if (n == null) continue
      this.sums.set(c.key, (this.sums.get(c.key) ?? 0) + n)
      this.counts.set(c.key, (this.counts.get(c.key) ?? 0) + 1)
    }
  }

  get any() {
    return this.cols.some(c => c.total)
  }

  result(): Record<string, unknown> {
    const out: Record<string, unknown> = {}
    for (const c of this.cols) {
      if (!c.total) continue
      if (c.total === 'count') out[c.key] = this.counts.get(c.key) ?? 0
      else if (c.total === 'avg') {
        const n = this.counts.get(c.key) ?? 0
        out[c.key] = n ? round2((this.sums.get(c.key) ?? 0) / n) : null
      } else out[c.key] = round2(this.sums.get(c.key) ?? 0)
    }
    return out
  }
}

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

/** A spreadsheet-safe text cell: values that a spreadsheet would run as formulas get a leading quote. */
export function neutralise(s: string): string {
  return /^[=+\-@\t\r]/.test(s) && !/^-\d+(\.\d+)?$/.test(s) ? `'${s}` : s
}
