// {{path}} templating for node configs. Plain path lookup: no expressions, no code. Import-free (the canvas runs it).

const TOKEN = /\{\{\s*([A-Za-z0-9_.\-[\]]+?)\s*\}\}/g
const BLOCKED = new Set(['__proto__', 'constructor', 'prototype'])

/** `a.b.0.c` against nested objects and arrays; undefined when any step is missing. Own properties only. */
export function resolvePath(scope: unknown, path: string): unknown {
  let cur: unknown = scope
  for (const raw of String(path).split('.')) {
    const key = raw.trim()
    if (!key || BLOCKED.has(key) || cur == null || typeof cur !== 'object') return undefined
    if (Array.isArray(cur)) {
      if (!/^\d+$/.test(key)) return undefined
      cur = cur[Number(key)]
    } else {
      if (!Object.prototype.hasOwnProperty.call(cur, key)) return undefined
      cur = (cur as Record<string, unknown>)[key]
    }
  }
  return cur
}

const show = (v: unknown): string => {
  if (v == null) return ''
  if (typeof v === 'string') return v
  if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'bigint') return String(v)
  try {
    return JSON.stringify(v) ?? ''
  } catch {
    return ''
  }
}

/** Every {{path}} in the string, or in every string of an object or array, replaced; a missing path becomes ''. */
export function renderTemplate<T>(value: T, scope: unknown): T {
  if (typeof value === 'string') return value.replace(TOKEN, (_m, path: string) => show(resolvePath(scope, path))) as T
  if (Array.isArray(value)) return value.map(v => renderTemplate(v, scope)) as T
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = renderTemplate(v, scope)
    return out as T
  }
  return value
}

/** The paths a string (or a nested value) refers to, for "which fields does this graph use". */
export function templatePaths(value: unknown, out: Set<string> = new Set()): Set<string> {
  if (typeof value === 'string') {
    for (const m of value.matchAll(TOKEN)) out.add(m[1])
  } else if (Array.isArray(value)) value.forEach(v => templatePaths(v, out))
  else if (value && typeof value === 'object') Object.values(value as Record<string, unknown>).forEach(v => templatePaths(v, out))
  return out
}
