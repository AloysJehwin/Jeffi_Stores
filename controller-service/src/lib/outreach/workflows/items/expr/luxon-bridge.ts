// Dates for the sandbox: QuickJS has no Intl, so Luxon runs on the host and the sandbox holds handles to its objects.
// Requests and answers are JSON; a Luxon object travels as { $lux: id, k: kind }.

import { DateTime, Duration, Interval, Settings } from 'luxon'

type Lux = DateTime | Duration | Interval
const KINDS = { DateTime, Duration, Interval } as const
type Kind = keyof typeof KINDS
const MAX_HANDLES = 50_000

const kindOf = (v: unknown): Kind | null => (DateTime.isDateTime(v) ? 'DateTime' : Duration.isDuration(v) ? 'Duration' : Interval.isInterval(v) ? 'Interval' : null)

const UNIT_ALIASES: Record<string, string> = { year: 'years', month: 'months', week: 'weeks', day: 'days', hour: 'hours', minute: 'minutes', second: 'seconds', millisecond: 'milliseconds', quarter: 'quarters', d: 'days', h: 'hours', m: 'minutes', s: 'seconds', ms: 'milliseconds', y: 'years', M: 'months', w: 'weeks', q: 'quarters' }
const durationUnit = (u: unknown): string => {
  const s = String(u ?? 'milliseconds')
  return UNIT_ALIASES[s] ?? s
}
const singularUnit = (u: unknown): string => durationUnit(u).replace(/s$/, '')

/** n8n's extra date methods, on top of Luxon's own. */
const DATE_EXTENSIONS: Record<string, (dt: DateTime, ...a: any[]) => unknown> = {
  beginningOf: (dt, unit = 'week') => dt.startOf(singularUnit(unit) as any),
  endOfMonth: dt => dt.endOf('month'),
  extract: (dt, unit = 'week') => {
    const u = String(unit)
    if (u === 'week' || u === 'weekNumber') return dt.weekNumber
    if (u === 'dayOfYear') return dt.ordinal
    if (u === 'weekday') return dt.weekday
    return dt.get(singularUnit(u) as any)
  },
  format: (dt, fmt: string) => dt.toFormat(fmt),
  isBetween: (dt, a: DateTime, b: DateTime) => {
    const [x, y] = a <= b ? [a, b] : [b, a]
    return dt > x && dt < y
  },
  isDst: dt => dt.isInDST,
  isWeekend: dt => dt.weekday > 5,
  isInLast: (dt, n = 0, unit = 'minutes') => {
    const now = DateTime.now()
    return dt <= now && dt >= now.minus({ [durationUnit(unit)]: Number(n) })
  },
  isInNext: (dt, n = 0, unit = 'minutes') => {
    const now = DateTime.now()
    return dt >= now && dt <= now.plus({ [durationUnit(unit)]: Number(n) })
  },
  diffTo: (dt, other: DateTime | string, unit: string | string[] = 'days') => {
    const o = typeof other === 'string' ? DateTime.fromISO(other) : other
    const units = (Array.isArray(unit) ? unit : [unit]).map(durationUnit)
    const d = dt.diff(o, units as any).toObject() as Record<string, number>
    return units.length === 1 ? Math.floor(d[units[0]] ?? 0) : d
  },
  diffToNow: (dt, unit: string | string[] = 'days') => DATE_EXTENSIONS.diffTo(DateTime.now(), dt, unit),
  toDateTime: dt => dt,
  isEmpty: () => false,
  isNotEmpty: () => true,
}

/** plus(5, 'days') and minus(5, 'days') next to Luxon's plus({ days: 5 }). */
const NUMERIC_ARITH = new Set(['plus', 'minus'])

export class LuxonBridge {
  private handles = new Map<number, Lux>()
  private next = 1
  constructor(private zone: string) {}

  private keep(v: Lux): { $lux: number; k: Kind } {
    if (this.handles.size >= MAX_HANDLES) throw new Error('Too many dates in one expression run')
    const id = this.next++
    this.handles.set(id, v)
    return { $lux: id, k: kindOf(v)! }
  }

  private revive(v: unknown): unknown {
    if (Array.isArray(v)) return v.map(x => this.revive(x))
    if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>
      if (typeof o.$lux === 'number') {
        const h = this.handles.get(o.$lux)
        if (!h) throw new Error('Date handle expired')
        return h
      }
      if (typeof o.$date === 'string') return new Date(o.$date)
      return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, this.revive(x)]))
    }
    return v
  }

  private encode(v: unknown, depth = 0): unknown {
    if (depth > 20) return null
    const k = kindOf(v)
    if (k) return this.keep(v as Lux)
    if (v instanceof Date) return { $date: Number.isNaN(v.getTime()) ? null : v.toISOString() }
    if (Array.isArray(v)) return v.map(x => this.encode(x, depth + 1))
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([key, x]) => [key, this.encode(x, depth + 1)]))
    if (typeof v === 'function' || typeof v === 'symbol') return null
    if (typeof v === 'bigint') return String(v)
    return v
  }

  /** The sandbox's one entry point: { op, ... } in, { v } or { e } out. */
  handle(reqJson: string): string {
    try {
      return JSON.stringify({ v: this.run(JSON.parse(reqJson)) })
    } catch (e) {
      return JSON.stringify({ e: (e as Error)?.message ?? String(e) })
    }
  }

  private withZone<T>(fn: () => T): T {
    const before = Settings.defaultZone
    Settings.defaultZone = this.zone
    try {
      return fn()
    } finally {
      Settings.defaultZone = before
    }
  }

  private run(req: { op: string; cls?: Kind; m?: string; id?: number; a?: unknown[]; p?: string; s?: unknown; f?: unknown }): unknown {
    return this.withZone(() => {
      if (req.op === 'now') return this.keep(DateTime.now().setZone(this.zone))
      if (req.op === 'today') return this.keep(DateTime.now().setZone(this.zone).startOf('day'))
      if (req.op === 'parse') return this.encode(parseDate(req.s, req.f, this.zone))
      if (req.op === 'sget') {
        const cls = KINDS[req.cls as Kind] as unknown as Record<string, unknown>
        if (!req.p || req.p.startsWith('_')) return undefined
        return this.encode(cls?.[req.p])
      }
      if (req.op === 'static') {
        const cls = KINDS[req.cls as Kind] as unknown as Record<string, unknown>
        const fn = cls?.[req.m ?? '']
        if (typeof fn !== 'function' || req.m?.startsWith('_')) throw new Error(`${req.cls}.${req.m} is not a function`)
        return this.encode((fn as (...a: unknown[]) => unknown).apply(cls, (req.a ?? []).map(x => this.revive(x))))
      }
      const target = this.handles.get(req.id ?? -1)
      if (!target) throw new Error('Date handle expired')
      const name = req.m ?? req.p ?? ''
      if (name.startsWith('_') || name === 'constructor') throw new Error(`${name} is not available`)
      if (req.op === 'isFn') return typeof (target as unknown as Record<string, unknown>)[name] === 'function' || (DateTime.isDateTime(target) && name in DATE_EXTENSIONS)
      if (req.op === 'get') return this.encode((target as unknown as Record<string, unknown>)[name])
      const args = (req.a ?? []).map(x => this.revive(x))
      if (DateTime.isDateTime(target)) {
        if (NUMERIC_ARITH.has(name) && typeof args[0] === 'number') return this.encode(target[name as 'plus']({ [durationUnit(args[1])]: args[0] }))
        if (!(typeof (target as unknown as Record<string, unknown>)[name] === 'function') && DATE_EXTENSIONS[name]) return this.encode(DATE_EXTENSIONS[name](target, ...args))
      }
      const fn = (target as unknown as Record<string, unknown>)[name]
      if (typeof fn !== 'function') throw new Error(`${name} is not a function`)
      return this.encode((fn as (...a: unknown[]) => unknown).apply(target, args))
    })
  }
}

/** A string, number or Date to a DateTime the way n8n's toDateTime() reads it. */
export function parseDate(v: unknown, format: unknown, zone: string): DateTime {
  if (DateTime.isDateTime(v)) return v
  if (v instanceof Date) return DateTime.fromJSDate(v, { zone })
  if (typeof v === 'number') {
    if (format === 's') return DateTime.fromSeconds(v, { zone })
    if (format === 'excel') return DateTime.fromMillis(Math.round((v - 25569) * 86400000), { zone: 'utc' }).setZone(zone)
    return DateTime.fromMillis(v, { zone })
  }
  const s = String(v ?? '').trim()
  if (typeof format === 'string' && format && !['ms', 's', 'excel'].includes(format)) return DateTime.fromFormat(s, format, { zone })
  if (/^\d{10,13}$/.test(s)) return DateTime.fromMillis(s.length === 13 ? Number(s) : Number(s) * 1000, { zone })
  for (const f of [DateTime.fromISO, DateTime.fromRFC2822, DateTime.fromHTTP, DateTime.fromSQL]) {
    const d = f(s, { zone })
    if (d.isValid) return d
  }
  const js = new Date(s)
  return Number.isNaN(js.getTime()) ? DateTime.invalid('unparsable', `"${s}" is not a date`) : DateTime.fromJSDate(js, { zone })
}
