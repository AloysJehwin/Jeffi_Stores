import { queryMany } from '@/lib/shared/db'
import { cleanGtin, validGtin } from '@/lib/channel-standard/gtin'
import { readSheet, suggestColumns } from '@/lib/marketplace/sheet'
import { gtinPrefix, normPart } from './rules'
import { UNITS_SQL, unitOf } from './units'
import { saveGtin, trustPrefix } from './writes'
import { BarcodeError, type Unit } from './types'

// Brand EAN sheet: a distributor or brand price list matched to units by part number, then by SKU.

export const MAX_ROWS = 20_000
export interface SheetRow {
  part?: string | null
  sku?: string | null
  ean: string
}
export interface SheetMatch {
  row: number
  ean: string
  unit: Unit
}
export interface SheetPreview {
  total: number
  matched: SheetMatch[]
  invalid: number[]
  duplicates: number[]
  ambiguous: number[]
  taken: number[]
  notFound: number[]
}

const SYNONYMS = {
  part: ['part number', 'part no', 'partno', 'mpn', 'model', 'model no', 'item code', 'catalog number', 'catalogue no', 'article'],
  sku: ['sku', 'our sku', 'seller sku', 'item no'],
  ean: ['ean', 'ean13', 'ean code', 'barcode', 'bar code', 'gtin', 'upc'],
}

/** The first sheet of an uploaded xlsx/csv: its headers, a suggested column for each field, and the rows as read. */
export function readUpload(buf: Buffer) {
  const s = readSheet(buf)
  return { headers: s.headers, suggested: suggestColumns(s.headers, SYNONYMS), rows: s.rows }
}

const cell = (v: unknown) => (v == null ? '' : String(v).trim())

/** Excel drops leading zeros and shows long codes as 8.9e12; digits only, zero-padded back to 12. */
export function eanCell(v: unknown): string {
  let s = cell(v).replace(/[\s-]/g, '')
  if (/^\d+\.0+$/.test(s)) s = s.replace(/\.0+$/, '')
  else if (/^\d(\.\d+)?e\+?\d+$/i.test(s)) s = Number(s).toFixed(0)
  if (/^\d{9,11}$/.test(s)) s = s.padStart(12, '0')
  return s
}

export function rowsFrom(raw: unknown): SheetRow[] {
  if (!Array.isArray(raw)) throw new BarcodeError('rows must be a list')
  if (raw.length > MAX_ROWS) throw new BarcodeError(`Send at most ${MAX_ROWS} rows at a time.`)
  return raw.map((r: any) => ({ part: cell(r?.part) || null, sku: cell(r?.sku) || null, ean: eanCell(r?.ean) }))
}

export async function previewSheet(rows: SheetRow[]): Promise<SheetPreview> {
  const out: SheetPreview = { total: rows.length, matched: [], invalid: [], duplicates: [], ambiguous: [], taken: [], notFound: [] }
  const parts = [...new Set(rows.map(r => normPart(r.part)).filter(Boolean))]
  const skus = [...new Set(rows.map(r => (r.sku ?? '').toLowerCase()).filter(Boolean))]
  const units = parts.length || skus.length
    ? (
        await queryMany(
          `SELECT * FROM (${UNITS_SQL}) x WHERE x.gtin IS NULL
             AND (upper(regexp_replace(COALESCE(x.part, ''), '[\\s\\-./\\\\]', '', 'g')) = ANY($3::text[]) OR lower(x.sku) = ANY($4::text[]))`,
          [null, null, parts, skus]
        )
      ).map(unitOf)
    : []
  const byPart = new Map<string, Unit[]>()
  const bySku = new Map<string, Unit[]>()
  const put = (m: Map<string, Unit[]>, k: string, u: Unit) => k && m.set(k, [...(m.get(k) ?? []), u])
  for (const u of units) {
    put(byPart, normPart(u.part), u)
    put(bySku, (u.sku ?? '').toLowerCase(), u)
  }
  const eans = rows.map(r => cleanGtin(r.ean)).filter(validGtin)
  const heldRows = eans.length
    ? await queryMany(
        `SELECT gtin FROM (SELECT gtin FROM products UNION ALL SELECT gtin FROM product_variants UNION ALL SELECT gtin FROM product_sub_variants) g WHERE g.gtin = ANY($1::text[])`,
        [eans]
      )
    : []
  const held = new Set(heldRows.map(r => r.gtin as string))
  const seenEan = new Set<string>()
  const used = new Set<string>()
  rows.forEach((r, i) => {
    const ean = cleanGtin(r.ean)
    if (!validGtin(ean)) return void out.invalid.push(i)
    if (seenEan.has(ean)) return void out.duplicates.push(i)
    seenEan.add(ean)
    if (held.has(ean)) return void out.taken.push(i)
    const byP = byPart.get(normPart(r.part)) ?? []
    const cand = byP.length ? byP : bySku.get((r.sku ?? '').toLowerCase()) ?? []
    if (!cand.length) return void out.notFound.push(i)
    if (cand.length > 1) return void out.ambiguous.push(i)
    if (used.has(cand[0].key)) return void out.duplicates.push(i)
    used.add(cand[0].key)
    out.matched.push({ row: i, ean, unit: cand[0] })
  })
  return out
}

/** Writes the matches (source brand_sheet, exact); a unit that gained a barcode meanwhile is left alone. */
export async function applySheet(rows: SheetRow[], by: string | null) {
  const p = await previewSheet(rows)
  let applied = 0
  for (const m of p.matched) {
    if (!(await saveGtin(m.unit.level, m.unit.unitId, m.ean, 'brand_sheet', 'exact'))) continue
    applied++
    const prefix = gtinPrefix(m.ean)
    if (prefix && m.unit.brandId) await trustPrefix(m.unit.brandId, prefix, 'brand_sheet', by)
  }
  return { applied, skipped: p.matched.length - applied, preview: { ...p, matched: p.matched.length } }
}
