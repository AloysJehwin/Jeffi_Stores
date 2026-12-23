// Text, id and date helpers for matching bank lines. Pure.

/** A UTR or reference as banks print it: letters and digits only, upper case; too short to trust → null. */
export function normUtr(v: string | null | undefined, min = 6): string | null {
  if (!v) return null
  const s = v.replace(/[^0-9A-Za-z]/g, '').toUpperCase()
  return s.length >= min ? s : null
}

/** Upper case, every run of non-alphanumerics a single space. */
export function normText(v: string | null | undefined): string {
  return (v ?? '').toUpperCase().replace(/[^0-9A-Z]+/g, ' ').trim()
}

/** Letters and digits only: where ids printed inside a narration are searched. */
export function compact(v: string | null | undefined): string {
  return (v ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '')
}

const STOP = new Set([
  'PVT', 'PRIVATE', 'LTD', 'LIMITED', 'LLP', 'INC', 'CO', 'THE', 'AND', 'OF', 'MS', 'MR', 'MRS', 'SHRI', 'SRI', 'SMT',
  'TO', 'FROM', 'BY', 'FOR', 'UPI', 'NEFT', 'IMPS', 'RTGS', 'NACH', 'ACH', 'TRF', 'TRANSFER', 'PAYMENT', 'PAY', 'PAID',
  'REF', 'NO', 'INR', 'RS', 'AC', 'BANK', 'DR', 'CR', 'TXN', 'IN', 'OUT', 'INB', 'MOB', 'NET', 'P2A', 'P2M', 'P2P', 'CMS',
])

/** Name words worth comparing: no legal suffixes, rails or numbers. */
export function tokens(v: string | null | undefined): string[] {
  return normText(v)
    .split(' ')
    .filter(w => w.length >= 2 && !STOP.has(w) && !/^\d+$/.test(w))
}

const sameWord = (a: string, b: string) => a === b || (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a)))

/** Share of the party's words found in the text (0..1); a long narration doesn't dilute it. */
export function nameScore(party: string | null | undefined, text: string | null | undefined): number {
  const want = [...new Set(tokens(party))]
  if (!want.length) return 0
  const have = tokens(text)
  if (!have.length) return 0
  const hits = want.filter(w => have.some(h => sameWord(w, h))).length
  return hits / want.length
}

const DAY = 86_400_000
const toUtc = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)))

/** b − a in whole days, for YYYY-MM-DD strings. */
export function daysBetween(a: string, b: string): number {
  return Math.round((toUtc(b) - toUtc(a)) / DAY)
}

export function addDays(d: string, n: number): string {
  return new Date(toUtc(d) + n * DAY).toISOString().slice(0, 10)
}

export const isIsoDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(toUtc(v)).toISOString().slice(0, 10) === v

/** Rupees (number or numeric string from Postgres) → integer paise. */
export function toPaise(v: unknown): number {
  if (v == null || v === '') return 0
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? Math.round(n * 100) : 0
}

/** Postgres bigint/int (often a string) → number. */
export const int = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v ?? 0)
  return Number.isFinite(n) ? Math.trunc(n) : 0
}

/** An amount the user typed in a search box ("1,250.50", "₹ 999") → paise, else null. */
export function amountQuery(q: string): number | null {
  const s = q.replace(/[₹,\s]/g, '').replace(/^rs\.?/i, '')
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null
  const p = Math.round(Number(s) * 100)
  return p > 0 ? p : null
}
