// Splits an n8n expression ('=Hello {{ $json.name }}!') into text and code segments. Braces inside strings and object
// literals don't end a segment.

export type Segment = { kind: 'text'; text: string } | { kind: 'code'; code: string }

export function segments(body: string): Segment[] {
  const out: Segment[] = []
  let i = 0
  let text = ''
  while (i < body.length) {
    if (body[i] === '{' && body[i + 1] === '{') {
      const end = codeEnd(body, i + 2)
      if (end < 0) {
        text += body.slice(i)
        break
      }
      if (text) out.push({ kind: 'text', text })
      text = ''
      out.push({ kind: 'code', code: body.slice(i + 2, end).trim() })
      i = end + 2
      continue
    }
    text += body[i++]
  }
  if (text) out.push({ kind: 'text', text })
  return out
}

/** Index of the '}}' closing a segment that starts at `from`, or -1. */
function codeEnd(s: string, from: number): number {
  let depth = 0
  let quote: string | null = null
  const tpl: number[] = []
  for (let i = from; i < s.length; i++) {
    const c = s[i]
    if (quote) {
      if (c === '\\') {
        i++
        continue
      }
      if (quote === '`' && c === '$' && s[i + 1] === '{') {
        tpl.push(depth)
        depth++
        quote = null
        i++
        continue
      }
      if (c === quote) quote = null
      continue
    }
    if (c === '"' || c === "'" || c === '`') {
      quote = c
      continue
    }
    if (c === '{') depth++
    else if (c === '}') {
      if (depth === 0 && s[i + 1] === '}') return i
      depth--
      if (tpl.length && tpl[tpl.length - 1] === depth) {
        tpl.pop()
        quote = '`'
      }
    }
  }
  return -1
}

/** The body after '=', or null when the value is not an expression. */
export const expressionBody = (v: unknown): string | null => (typeof v === 'string' && v.startsWith('=') ? v.slice(1) : null)

/** One `{{ }}` and nothing else: the result keeps its type instead of becoming text. */
export function singleCode(segs: Segment[]): string | null {
  return segs.length === 1 && segs[0].kind === 'code' ? segs[0].code : null
}
