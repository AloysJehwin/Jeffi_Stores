// Item helpers shared by the items engine and its nodes. No imports beyond types: the editor bundles it.

import type { BinaryRef, Item, PairedItem } from './types'

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** Splits 'a.b[0].c' into ['a', 'b', 0, 'c']; with dotNotation false the whole string is one key. */
export function splitPath(path: string, dotNotation = true): (string | number)[] {
  if (!dotNotation) return [path]
  const out: (string | number)[] = []
  for (const part of path.split('.')) {
    const re = /([^[\]]+)|\[(\d+)\]|\[["']([^"']*)["']\]/g
    let m: RegExpExecArray | null
    let any = false
    while ((m = re.exec(part))) {
      any = true
      if (m[1] !== undefined) out.push(m[1])
      else if (m[2] !== undefined) out.push(Number(m[2]))
      else out.push(m[3])
    }
    if (!any && part === '') out.push('')
  }
  return out
}

/** The value at a dotted path, or undefined. */
export function getPath(obj: unknown, path: string, dotNotation = true): unknown {
  if (path === '') return obj
  let cur: unknown = obj
  for (const k of splitPath(path, dotNotation)) {
    if (cur == null || typeof cur !== 'object') return undefined
    cur = (cur as Record<string | number, unknown>)[k]
  }
  return cur
}

export function hasPath(obj: unknown, path: string, dotNotation = true): boolean {
  let cur: unknown = obj
  for (const k of splitPath(path, dotNotation)) {
    if (cur == null || typeof cur !== 'object' || !(k in (cur as object))) return false
    cur = (cur as Record<string | number, unknown>)[k]
  }
  return true
}

/** Sets a value at a dotted path, creating objects (or arrays for numeric keys) on the way. */
export function setPath(obj: Record<string, unknown>, path: string, value: unknown, dotNotation = true): void {
  const keys = splitPath(path, dotNotation)
  let cur: Record<string | number, unknown> = obj
  keys.forEach((k, i) => {
    if (i === keys.length - 1) {
      cur[k] = value
      return
    }
    const next = cur[k]
    if (next == null || typeof next !== 'object') cur[k] = typeof keys[i + 1] === 'number' ? [] : {}
    cur = cur[k] as Record<string | number, unknown>
  })
}

export function deletePath(obj: Record<string, unknown>, path: string, dotNotation = true): void {
  const keys = splitPath(path, dotNotation)
  let cur: unknown = obj
  for (let i = 0; i < keys.length - 1; i++) {
    if (cur == null || typeof cur !== 'object') return
    cur = (cur as Record<string | number, unknown>)[keys[i]]
  }
  if (cur && typeof cur === 'object') delete (cur as Record<string | number, unknown>)[keys[keys.length - 1]]
}

/** A deep copy of plain data (structuredClone drops nothing JSON-like). */
export const clone = <T>(v: T): T => (v === undefined ? v : (structuredClone(v) as T))

/** Wraps a value as an item's json: objects stay, anything else goes under `data` (n8n's rule for non-objects). */
export function asJson(v: unknown): Record<string, unknown> {
  if (isObj(v)) return v
  return { data: v }
}

/** Plain objects (or { json }) to items, each paired with input item `i` when given. */
export function toItems(values: unknown[], pairedItem?: (i: number) => PairedItem | PairedItem[] | undefined): Item[] {
  return values.map((v, i) => {
    const item: Item = isObj(v) && isObj(v.json) ? { json: v.json as Record<string, unknown>, ...(isObj(v.binary) ? { binary: v.binary as Record<string, BinaryRef> } : {}) } : { json: asJson(v) }
    const p = pairedItem?.(i)
    if (p !== undefined) item.pairedItem = p
    return item
  })
}

/** A new item from `json`, keeping the input item's pairing (and binary unless told not to). */
export function derive(input: Item, index: number, json: Record<string, unknown>, keepBinary = true): Item {
  const out: Item = { json, pairedItem: { item: index } }
  if (keepBinary && input.binary) out.binary = input.binary
  return out
}

/** Comma-separated field names ('a, b.c') to a list. */
export const fieldList = (v: unknown): string[] =>
  (Array.isArray(v) ? v.map(String) : String(v ?? '').split(','))
    .map(s => s.trim())
    .filter(Boolean)

/** Loose equality used by dedupe, merge-by-field and compare: same JSON, or same text when `fuzzy`. */
export function sameValue(a: unknown, b: unknown, fuzzy = false): boolean {
  if (a === b) return true
  if (fuzzy) {
    if (a == null && b == null) return true
    if (typeof a !== 'object' && typeof b !== 'object') return String(a ?? '') === String(b ?? '')
  }
  return JSON.stringify(a) === JSON.stringify(b)
}

/** A stable key for grouping and dedupe. */
export const keyOf = (v: unknown): string => (typeof v === 'string' ? `s:${v}` : `j:${JSON.stringify(v ?? null)}`)

export const isPlainObject = isObj

/** Deep merge for Merge's clash handling: arrays and scalars from `b` win. */
export function deepMerge(a: Record<string, unknown>, b: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...a }
  for (const [k, v] of Object.entries(b)) out[k] = isObj(v) && isObj(out[k]) ? deepMerge(out[k] as Record<string, unknown>, v) : v
  return out
}

/** Bytes of a JSON value, for the output caps. */
export const jsonBytes = (v: unknown): number => {
  try {
    return JSON.stringify(v)?.length ?? 0
  } catch {
    return 0
  }
}
