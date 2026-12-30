import { cleanGtin, validGtin } from '@/lib/channel-standard/gtin'
import type { AmazonHit } from './types'

// Pure matching rules: normalising, keyword building, scoring and reading Amazon's answer.

/** Part numbers compare without case, spaces, dashes, dots and slashes. */
export const normPart = (s: unknown): string => String(s ?? '').toUpperCase().replace(/[\s\-./\\]/g, '')
export const normBrand = (s: unknown): string => String(s ?? '').toLowerCase().replace(/\s+/g, '')

/** First 7 digits of the 13-digit form (a UPC-12 gets a leading 0, a GTIN-14 loses its indicator digit). */
export function gtinPrefix(raw: string | null | undefined): string | null {
  const s = cleanGtin(raw)
  if (!validGtin(s)) return null
  const g13 = s.length === 14 ? s.slice(1) : s.padStart(13, '0')
  return g13.slice(0, 7)
}

/** The same trade item under any length: compare as 14 digits. */
export const sameGtin = (a: string | null | undefined, b: string | null | undefined): boolean =>
  !!a && !!b && cleanGtin(a).padStart(14, '0') === cleanGtin(b).padStart(14, '0')

/** TAP-1415 -> 1415 (a leading letters-only segment of 2-4 characters dropped, a trailing -V too). */
export function skuPart(sku: string | null | undefined): string | null {
  const s = String(sku ?? '').trim().replace(/-V$/i, '')
  const m = s.match(/^[A-Za-z]{2,4}[-_\s]+(.+)$/)
  return m ? m[1].trim() : null
}

const STOP = new Set(['with', 'for', 'and', 'the', 'of', 'pack', 'pcs', 'pc', 'set'])

/** Amazon ANDs every word, so the query is short: no parentheses, no clutter, at most 8 words. */
export function searchWords(brand: string | null, name: string, label: string): string {
  const text = [brand, name, label].filter(Boolean).join(' ').replace(/\([^)]*\)/g, ' ')
  const seen = new Set<string>()
  const out: string[] = []
  for (const w of text.split(/[^A-Za-z0-9./"']+/)) {
    const k = w.toLowerCase()
    if (!w || w.length < 2 && !/\d/.test(w) || STOP.has(k) || seen.has(k)) continue
    seen.add(k)
    out.push(w)
    if (out.length >= 8) break
  }
  return out.join(' ')
}

/** Share of our words the Amazon title has, 0 to 100. */
export function tokenScore(ours: string, title: string | null): number {
  const toks = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 1)
  const a = [...new Set(toks(ours))]
  const b = new Set(toks(title ?? ''))
  if (!a.length) return 0
  return Math.round((a.filter(w => b.has(w)).length / a.length) * 10000) / 100
}

const first = (v: any): string | null => {
  const x = Array.isArray(v) ? v[0] : v
  const s = x && typeof x === 'object' ? x.value : x
  return s == null || s === '' ? null : String(s)
}

export function readItem(item: any): AmazonHit | null {
  if (!item?.asin) return null
  const s = item.summaries?.[0] ?? {}
  const attrs = item.attributes ?? {}
  const ids: string[] = []
  for (const grp of item.identifiers ?? [])
    for (const i of grp?.identifiers ?? [])
      if (['EAN', 'UPC', 'GTIN'].includes(String(i?.identifierType).toUpperCase()) && validGtin(i?.identifier)) ids.push(cleanGtin(i.identifier))
  const ean = ids.find(x => x.length === 13) ?? ids[0] ?? null
  const imgs = (item.images?.[0]?.images ?? []) as any[]
  const image = (imgs.find(i => i?.variant === 'MAIN') ?? imgs[0])?.link ?? null
  return {
    asin: String(item.asin),
    title: s.itemName ?? null,
    brand: s.brand ?? s.brandName ?? first(attrs.brand) ?? null,
    part: first(attrs.part_number) ?? s.partNumber ?? null,
    model: first(attrs.model_number) ?? s.modelNumber ?? null,
    ean,
    image,
  }
}

export const hitHasPart = (h: AmazonHit, part: string): boolean => {
  const n = normPart(part)
  return !!n && (normPart(h.part) === n || normPart(h.model) === n)
}
