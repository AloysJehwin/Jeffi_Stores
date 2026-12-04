// {{path}} and {{= expression }} templating for node configs. Paths are plain lookups; expressions are JSONata (expr/),
// which evaluates asynchronously: renderTemplateAsync runs them, the sync renderTemplate only uses results it is handed
// (opts.exprs). Browser-safe (the canvas runs it).

import { collectExpressions, evaluate, expressionPaths, scan, wholeExpression, ExprError } from './expr'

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

export interface RenderOptions {
  /** Paths left as written (the http.request node resolves {{secrets.*}} itself). */
  keep?: (path: string) => boolean
  /** Results of `{{= }}` keyed by the expression text (see evaluateExpressions); one missing renders as ''. */
  exprs?: Map<string, unknown>
  /** An expression that failed in renderTemplateAsync: it renders empty and is reported. */
  onError?: (f: ExpressionFailure) => void
}

export interface ExpressionFailure {
  field: string
  expression: string
  message: string
}

/** Every {{path}} in the string, or in every string of an object or array, replaced; a missing path becomes ''. */
export function renderTemplate<T>(value: T, scope: unknown, o?: RenderOptions): T {
  if (typeof value === 'string' && value.includes('{{=')) return renderMixed(value, scope, o) as T
  if (typeof value === 'string') return value.replace(TOKEN, (m, path: string) => (o?.keep?.(path) ? m : show(resolvePath(scope, path)))) as T
  if (Array.isArray(value)) return value.map(v => renderTemplate(v, scope, o)) as T
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = renderTemplate(v, scope, o)
    return out as T
  }
  return value
}

/** A string with `{{= }}`: one expression alone keeps its type, in longer text each renders as text. */
function renderMixed(text: string, scope: unknown, o?: RenderOptions): unknown {
  const whole = wholeExpression(text)
  if (whole !== null) {
    const v = o?.exprs?.get(whole)
    return v === undefined ? '' : v
  }
  return scan(text)
    .map(s => (s.kind === 'text' ? s.text : s.kind === 'path' ? (o?.keep?.(s.path) ? s.raw : show(resolvePath(scope, s.path))) : show(o?.exprs?.get(s.expr))))
    .join('')
}

/** Evaluates every `{{= }}` in the value against the scope; a failure becomes undefined and goes to onError. */
export async function evaluateExpressions(value: unknown, scope: unknown, onError?: (f: ExpressionFailure) => void): Promise<Map<string, unknown>> {
  const out = new Map<string, unknown>()
  for (const { field, expr } of collectExpressions(value)) {
    if (out.has(expr)) continue
    try {
      out.set(expr, await evaluate(expr, scope))
    } catch (err) {
      out.set(expr, undefined)
      onError?.({ field, expression: expr, message: err instanceof ExprError || err instanceof Error ? err.message : String(err) })
    }
  }
  return out
}

/** renderTemplate with `{{= }}` evaluated first. The same scope renders paths and expressions; results are not rendered again. */
export async function renderTemplateAsync<T>(value: T, scope: unknown, o?: RenderOptions): Promise<T> {
  const exprs = await evaluateExpressions(value, scope, o?.onError)
  return renderTemplate(value, scope, { ...o, exprs })
}

/** The paths a string (or a nested value) refers to, for "which fields does this graph use". */
export function templatePaths(value: unknown, out: Set<string> = new Set()): Set<string> {
  if (typeof value === 'string' && value.includes('{{=')) {
    for (const s of scan(value)) {
      if (s.kind === 'path') out.add(s.path)
      else if (s.kind === 'expr') for (const p of expressionPaths(s.expr)) out.add(p)
    }
  } else if (typeof value === 'string') {
    for (const m of value.matchAll(TOKEN)) out.add(m[1])
  } else if (Array.isArray(value)) value.forEach(v => templatePaths(v, out))
  else if (value && typeof value === 'object') Object.values(value as Record<string, unknown>).forEach(v => templatePaths(v, out))
  return out
}
