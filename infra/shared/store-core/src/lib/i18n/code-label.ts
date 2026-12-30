// A stored code (status, role, reason, unit, kind) as the reader's language: its catalog entry, else the code spelled out.
export type CodeTranslator = ((key: string) => string) & { has: (key: string) => boolean }

const camel = (code: string) => code.replace(/[_\s-]+([a-z0-9])/gi, (_, c: string) => c.toUpperCase())

/** `out_for_delivery` and `OUT-FOR-DELIVERY` read `Out for delivery`. */
export function spellOut(code: string | null | undefined): string {
  const text = String(code ?? '').replace(/[_-]+/g, ' ').trim()
  if (!text) return ''
  const lower = text === text.toUpperCase() ? text.toLowerCase() : text
  return lower.charAt(0).toUpperCase() + lower.slice(1)
}

/** `codeLabel(t, 'orders.status', 'out_for_delivery')` asks `orders.status.out_for_delivery`, then `outForDelivery`. */
export function codeLabel(t: CodeTranslator, prefix: string, code: string | null | undefined, fallback?: string): string {
  const value = String(code ?? '').trim()
  if (!value) return fallback ?? ''
  const safe = value.replace(/\./g, '_')
  for (const key of [safe, camel(safe), camel(safe.toLowerCase())]) {
    if (t.has(`${prefix}.${key}`)) return t(`${prefix}.${key}`)
  }
  return fallback ?? spellOut(value)
}
