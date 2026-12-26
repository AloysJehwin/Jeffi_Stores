import { DEFAULT_CURRENCY, numberTagFor } from '@jeffi/i18n'

// {{var}} / {var} renderer — same token grammar as the monolith's templates/variables-shared.ts.
const TOKEN_RE = /\{\{\s*([a-z_][a-z0-9_]*)\s*\}\}|\{\s*([a-z_][a-z0-9_]*)\s*\}/gi
export type Vars = Record<string, string | number | boolean | null | undefined>

/** What formatMoney prints before an amount in English: '€', '$', 'CHF ' (with Intl's no-break space). */
export function currencyPrefix(currency: string): string {
  try {
    const parts = new Intl.NumberFormat(numberTagFor(currency, 'en'), { style: 'currency', currency }).formatToParts(1)
    const at = parts.findIndex(p => p.type === 'integer')
    const before = parts.slice(0, Math.max(at, 0)).map(p => p.value).join('')
    if (before) return before
  } catch {}
  return `${currency} `
}

// The standard templates are shared by every store and write the default currency's sign before an amount token.
const DEFAULT_SIGN = currencyPrefix(DEFAULT_CURRENCY)
const SIGN_BEFORE_TOKEN = new RegExp(`${DEFAULT_SIGN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=${TOKEN_RE.source})`, 'gi')

// What the standard copy words for India, as a store abroad says it (test/render.test.ts reads the whole catalog).
const SAID_ABROAD: [string, string][] = [
  ['such as a flat number, landmark or PIN code, ', 'such as an apartment number or the postcode, '],
  ['Check that the address and landmark on your order are complete', 'Check that the address on your order is complete'],
  ['Track it with AWB {{awb}}', 'Track it with number {{awb}}'],
  ['Tracking number (AWB)', 'Tracking number'],
  ['. AWB {{awb}}. ', '. Tracking number {{awb}}. '],
]

/** A template as a store in `currency` reads it: outside India its own sign before each amount token, and no words only
 *  India uses. */
export function withStoreCurrency<T extends string | null | undefined>(text: T, currency?: string | null): T {
  const code = (currency ?? '').trim().toUpperCase()
  if (!text || !code || code === DEFAULT_CURRENCY) return text
  const prefix = currencyPrefix(code)
  return SAID_ABROAD.reduce((s, [india, abroad]) => s.replaceAll(india, abroad), (text as string).replace(SIGN_BEFORE_TOKEN, () => prefix)) as T
}

const RS_BEFORE_TOKEN = new RegExp(`Rs\\.\\s?(?=${TOKEN_RE.source})`, 'gi')
const PLATFORM_SIGNATURE = / - Jeffi Stores$/

/** A standard SMS as a store outside India sends it. The texts registered in India write "Rs." and end with the platform's
 *  name; there the store's currency and its own name stand in their place. */
export function smsAbroad(body: string, currency: string): string {
  return withStoreCurrency(body, currency)
    .replace(RS_BEFORE_TOKEN, () => currencyPrefix(currency))
    .replace(PLATFORM_SIGNATURE, ' - {{store_name}}')
}

const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export function render(input: string, vars: Vars, html = false): string {
  if (!input) return input
  const lower = new Map(Object.entries(vars).filter(([, v]) => v != null).map(([k, v]) => [k.toLowerCase(), String(v)]))
  return input.replace(TOKEN_RE, (m, a: string, b: string) => {
    const v = lower.get((a || b).toLowerCase())
    if (v === undefined) return m
    return html ? esc(v) : v
  })
}

export function tokenKeys(input: string): string[] {
  const out = new Set<string>()
  for (const m of (input || '').matchAll(TOKEN_RE)) out.add((m[1] || m[2]).toLowerCase())
  return [...out]
}

export function missingKeys(input: string, vars: Vars): string[] {
  const have = new Set(Object.keys(vars).map(k => k.toLowerCase()))
  return tokenKeys(input).filter(k => !have.has(k))
}
