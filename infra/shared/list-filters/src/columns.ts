// Own columns on a list: one ordered array per person and list. `key` shows a standard column,
// `-key` hides one, `+key` adds one of the list's extra columns (see ListColumn). Client-safe.

export type ListColumnFormat = 'text' | 'date' | 'datetime' | 'money' | 'number' | 'percent' | 'person' | 'word'

/** An extra column a list offers; `sql` reads the value on the entity's root alias. */
export interface ListColumn {
  key: string
  /** Its heading (admin.kit.listTools.columns.label.*) when other than `key`. */
  label?: string
  sql: string
  format: ListColumnFormat
  /** ORDER BY expression when other than `sql`; false: not sortable. */
  sort?: string | false
  /** For 'word': value → label, or a word group of the kit ('status.payment'). */
  words?: Record<string, string> | string
  /** A stricter scope it takes besides the list's, where the record's page shows the value only to holders of it: without
   *  it the column is not offered and its values are not given out. It never sorts (a sort is built without the caller). */
  scope?: string
}

/** What the browser learns of an extra column. */
export interface ListColumnMeta {
  key: string
  label: string
  format: ListColumnFormat
  sortable: boolean
  words?: Record<string, string> | string
}

export interface ArrangedColumn {
  key: string
  extra: boolean
}

export const LIST_KEY_RE = /^[a-z][a-z0-9_-]{0,40}(\.[a-z][a-z0-9_-]{0,20})?$/
const ENTRY_RE = /^[+-]?[a-z][a-z0-9_]{0,47}$/
export const MAX_COLUMN_ENTRIES = 60
/** Rows one values request may ask for. */
export const MAX_COLUMN_IDS = 200

export const columnId = (c: ArrangedColumn) => (c.extra ? `+${c.key}` : c.key)

/** A stored choice cleaned: known shape, no repeats, `+key` only for offered extras; null when it isn't a list. */
export function cleanColumnChoice(raw: unknown, extras: ReadonlySet<string>): string[] | null {
  if (!Array.isArray(raw)) return null
  const seen = new Set<string>()
  const out: string[] = []
  for (const e of raw) {
    if (typeof e !== 'string' || !ENTRY_RE.test(e) || seen.has(e.replace(/^-/, ''))) continue
    if (e.startsWith('+') && !extras.has(e.slice(1))) continue
    seen.add(e.replace(/^-/, ''))
    out.push(e)
    if (out.length >= MAX_COLUMN_ENTRIES) break
  }
  return out
}

/**
 * The columns shown, in order. Fixed columns (no title to choose by) and standard columns the choice
 * doesn't name (new since it was saved) keep their place: leading and trailing ones at the edges, others
 * after the latest-placed column they follow by default.
 */
export function arrangeColumns(standard: string[], choice: string[] | null | undefined, fixed: ReadonlySet<string> = new Set(), extras?: ReadonlySet<string>): ArrangedColumn[] {
  const std = (key: string): ArrangedColumn => ({ key, extra: false })
  if (!choice?.length) return standard.map(std)
  const movable = standard.filter(k => !fixed.has(k))
  if (!movable.length) return standard.map(std)
  const first = standard.indexOf(movable[0])
  const last = standard.indexOf(movable[movable.length - 1])
  const middle = standard.slice(first, last + 1)
  const inMiddle = new Set(middle)
  const named = new Set<string>()
  const out: ArrangedColumn[] = []
  for (const e of choice) {
    if (e.startsWith('+')) {
      if (!extras || extras.has(e.slice(1))) out.push({ key: e.slice(1), extra: true })
      continue
    }
    const key = e.replace(/^-/, '')
    if (!inMiddle.has(key) || fixed.has(key) || named.has(key)) continue
    named.add(key)
    if (!e.startsWith('-')) out.push(std(key))
  }
  middle.forEach((key, i) => {
    if (named.has(key)) return
    const before = new Set(middle.slice(0, i))
    let at = 0
    out.forEach((c, j) => {
      if (!c.extra && before.has(c.key)) at = j + 1
    })
    out.splice(at, 0, std(key))
  })
  return [...standard.slice(0, first).map(std), ...out, ...standard.slice(last + 1).map(std)]
}

/** What to store for the menu's order and ticks: nothing (null) when it is the standard set. */
export function encodeColumnChoice(order: ArrangedColumn[], shown: ReadonlySet<string>, standard: string[]): string[] | null {
  const out: string[] = []
  for (const c of order) {
    const on = shown.has(columnId(c))
    if (c.extra) {
      if (on) out.push(`+${c.key}`)
    } else out.push(on ? c.key : `-${c.key}`)
  }
  const plain = out.filter(e => !e.startsWith('-') && !e.startsWith('+'))
  const std = standard.filter(k => out.includes(k) || out.includes(`-${k}`))
  return out.length === plain.length && plain.join() === std.join() ? null : out
}
