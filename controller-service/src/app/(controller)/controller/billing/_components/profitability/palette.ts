import type { SpendGroup } from '@controller/lib/overviews/profitability'

const c = (scale: 'accent' | 'primary' | 'secondary', shade: number) => `rgb(var(--c-${scale}-${shade}))`

export const SPEND_COLOR: Record<SpendGroup, string> = {
  ai: c('primary', 500),
  cloud: c('accent', 600),
  messaging: c('accent', 300),
  domains: c('secondary', 400),
  fees: c('primary', 300),
  other: c('secondary', 300),
}

export const FLOW_COLOR = { income: c('accent', 600), spend: c('primary', 500), profit: c('secondary', 400) }

/** Rupees: whole above ₹100, paise below (AI calls and messages cost fractions), a real minus sign. */
export function inr(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '–'
  const a = Math.abs(n)
  const body = a >= 100 || Number.isInteger(a) ? Math.round(a).toLocaleString('en-IN') : a.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return `${n < 0 && body !== '0' && body !== '0.00' ? '−' : ''}Rs ${body}`
}

/** "1 top-up", "3 top-ups". */
export const plural = (n: number, word: string) => `${n.toLocaleString('en-IN')} ${word}${n === 1 ? '' : 's'}`

/** A fraction as a percent ("38%"), or a dash. */
export function pctOf(v: number | null | undefined, digits = 0): string {
  if (v == null || !Number.isFinite(v)) return '–'
  const body = Math.abs(v * 100).toFixed(digits)
  return `${v < 0 && Number(body) !== 0 ? '−' : ''}${body}%`
}

/** This page with the store (or all stores) and the period kept. */
export function profitHref(q: { from?: string; to?: string }, tenantId?: string | null) {
  const p = new URLSearchParams()
  if (tenantId) p.set('tenant', tenantId)
  if (q.from) p.set('from', q.from)
  if (q.to) p.set('to', q.to)
  const s = p.toString()
  return `/billing/profitability${s ? `?${s}` : ''}`
}
