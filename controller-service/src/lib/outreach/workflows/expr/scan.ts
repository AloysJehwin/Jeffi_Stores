// Splits a string into text, {{path}} and {{= expression }} parts. No imports: the canvas and the server share it.

export type Seg = { kind: 'text'; text: string } | { kind: 'path'; path: string; raw: string } | { kind: 'expr'; expr: string; raw: string }

const PATH = /\{\{\s*([A-Za-z0-9_.\-[\]]+?)\s*\}\}/y

/** Index of the `}}` that closes an expression starting at `from`: quotes, `names` and comments are skipped, braces nest. */
function closeAt(s: string, from: number): number {
  let depth = 0
  for (let i = from; i < s.length; i++) {
    const c = s[i]
    if (c === '"' || c === "'" || c === '`') {
      for (i++; i < s.length && s[i] !== c; i++) if (s[i] === '\\' && c !== '`') i++
    } else if (c === '/' && s[i + 1] === '*') {
      const e = s.indexOf('*/', i + 2)
      if (e < 0) return -1
      i = e + 1
    } else if (c === '{') depth++
    else if (c === '}') {
      if (depth === 0 && s[i + 1] === '}') return i
      if (depth > 0) depth--
    }
  }
  return -1
}

export function scan(text: string): Seg[] {
  const out: Seg[] = []
  let lit = ''
  const flush = () => {
    if (lit) out.push({ kind: 'text', text: lit })
    lit = ''
  }
  for (let i = 0; i < text.length; ) {
    if (text[i] === '{' && text[i + 1] === '{') {
      if (/^\{\{\s*=/.test(text.slice(i, i + 40))) {
        const start = text.indexOf('=', i + 2) + 1
        const end = closeAt(text, start)
        if (end >= 0) {
          flush()
          out.push({ kind: 'expr', expr: text.slice(start, end).trim(), raw: text.slice(i, end + 2) })
          i = end + 2
          continue
        }
      } else {
        PATH.lastIndex = i
        const m = PATH.exec(text)
        if (m) {
          flush()
          out.push({ kind: 'path', path: m[1], raw: m[0] })
          i += m[0].length
          continue
        }
      }
    }
    lit += text[i++]
  }
  flush()
  return out
}

export const hasExpression = (text: string): boolean => text.includes('{{') && scan(text).some(s => s.kind === 'expr')

/** The expression when the whole (trimmed) text is exactly one `{{= }}`, else null. */
export function wholeExpression(text: string): string | null {
  if (!text.includes('{{')) return null
  const segs = scan(text.trim())
  return segs.length === 1 && segs[0].kind === 'expr' ? segs[0].expr : null
}

export interface FoundExpression {
  /** Dotted place in the value: `body`, `headers.X-Id`, `items.0`. */
  field: string
  expr: string
}

/** Every `{{= }}` in a string, or in every string of an object or array, with where it sits. */
export function collectExpressions(value: unknown, field = '', out: FoundExpression[] = []): FoundExpression[] {
  if (typeof value === 'string') {
    if (value.includes('{{=')) for (const s of scan(value)) if (s.kind === 'expr') out.push({ field, expr: s.expr })
  } else if (Array.isArray(value)) value.forEach((v, i) => collectExpressions(v, field ? `${field}.${i}` : String(i), out))
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value as Record<string, unknown>)) collectExpressions(v, field ? `${field}.${k}` : k, out)
  return out
}
