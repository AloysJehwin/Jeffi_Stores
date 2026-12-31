// A supplier catalogue as CSV, out and back in. Costs are per base unit, ex GST unless gst_inclusive says
// otherwise; on the way in a blank cell leaves that value as it is.
import { neutralise } from '@/lib/export/format'
import { linkPatch, type CatalogueRow, type LinkFields } from './supplier-catalogue'

export const CSV_COLUMNS = [
  'sku', 'supplier_sku', 'product', 'variant', 'list_price', 'discount_pct', 'unit_cost', 'gst_inclusive', 'purchase_unit', 'purchase_unit_factor',
  'moq', 'lead_time_days', 'preferred', 'notes',
] as const
export const MAX_IMPORT_ROWS = 2000

const cell = (v: unknown) => {
  const s = neutralise(v == null ? '' : String(v))
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
const yesNo = (b: boolean) => (b ? 'yes' : 'no')

/** Outside India a cost has no GST side, so the file leaves gst_inclusive out. */
export function catalogueCsv(rows: CatalogueRow[], india = true): string {
  const out: string[] = [CSV_COLUMNS.filter(c => india || c !== 'gst_inclusive').join(',')]
  for (const r of rows) {
    const leaf = [r.variant_name, r.sub_variant_name].filter(Boolean).join(' / ')
    out.push(
      [
        r.sku, r.supplier_sku, r.product_name, leaf, r.list_price, r.discount_pct, r.unit_cost.toFixed(2), ...(india ? [yesNo(r.gst_inclusive)] : []), r.purchase_unit,
        r.purchase_unit_factor, r.moq, r.lead_time_days, yesNo(r.is_preferred), r.notes,
      ].map(cell).join(',')
    )
  }
  return `${out.join('\r\n')}\r\n`
}

/** RFC 4180 rows; the delimiter (comma, semicolon or tab) is read off the header line. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '')
  const head = src.slice(0, src.search(/\r?\n|$/))
  const delim = [',', ';', '\t'].reduce((best, d) => (head.split(d).length > head.split(best).length ? d : best), ',')
  const rows: string[][] = []
  let row: string[] = []
  let cur = ''
  let quoted = false
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (quoted) {
      if (ch !== '"') cur += ch
      else if (src[i + 1] === '"') {
        cur += '"'
        i++
      } else quoted = false
    } else if (ch === '"' && cur === '') quoted = true
    else if (ch === delim) {
      row.push(cur)
      cur = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++
      row.push(cur)
      rows.push(row)
      row = []
      cur = ''
    } else cur += ch
  }
  if (cur !== '' || row.length) {
    row.push(cur)
    rows.push(row)
  }
  return rows.filter(r => r.some(c => c.trim() !== ''))
}

type Field =
  | 'sku' | 'supplier_sku' | 'list_price' | 'discount_pct' | 'unit_cost' | 'gst_inclusive' | 'purchase_unit' | 'purchase_unit_factor' | 'moq'
  | 'lead_time_days' | 'is_preferred' | 'notes'

// Our own export's headers, and the names suppliers' price lists tend to use.
const HEADERS: Record<string, Field> = {
  sku: 'sku', our_sku: 'sku', item_sku: 'sku',
  supplier_sku: 'supplier_sku', supplier_code: 'supplier_sku', vendor_code: 'supplier_sku', vendor_sku: 'supplier_sku',
  part_number: 'supplier_sku', item_code: 'supplier_sku',
  list_price: 'list_price', catalogue_price: 'list_price', catalog_price: 'list_price', list_rate: 'list_price',
  discount_pct: 'discount_pct', discount: 'discount_pct', 'discount_%': 'discount_pct', disc: 'discount_pct', 'disc_%': 'discount_pct',
  unit_cost: 'unit_cost', cost: 'unit_cost', price: 'unit_cost', buy_price: 'unit_cost', rate: 'unit_cost',
  gst_inclusive: 'gst_inclusive', incl_gst: 'gst_inclusive',
  purchase_unit: 'purchase_unit', purchase_unit_factor: 'purchase_unit_factor', pack_size: 'purchase_unit_factor',
  moq: 'moq', min_order_qty: 'moq',
  lead_time_days: 'lead_time_days', lead_time: 'lead_time_days', lead_days: 'lead_time_days',
  preferred: 'is_preferred', is_preferred: 'is_preferred',
  notes: 'notes',
}
const YES = new Set(['yes', 'y', 'true', '1'])
const NO = new Set(['no', 'n', 'false', '0'])

export interface ImportLine {
  /** 1-based line in the file, the header being line 1. */
  line: number
  sku: string | null
  supplier_sku: string | null
  patch: Partial<LinkFields>
  /** The first bad field, or null. */
  error: string | null
}

export type ImportFatal = 'empty' | 'noKey' | 'tooMany'

export function parseCatalogueCsv(text: string): { lines: ImportLine[]; fatal?: ImportFatal } {
  const rows = parseCsv(text)
  if (rows.length < 2) return { lines: [], fatal: 'empty' }
  if (rows.length - 1 > MAX_IMPORT_ROWS) return { lines: [], fatal: 'tooMany' }
  const fields = rows[0].map(h => HEADERS[h.trim().toLowerCase().replace(/[\s-]+/g, '_')] ?? null)
  if (!fields.includes('sku') && !fields.includes('supplier_sku')) return { lines: [], fatal: 'noKey' }
  const lines = rows.slice(1).map((cells, i): ImportLine => {
    const body: Record<string, unknown> = {}
    let error: string | null = null
    fields.forEach((f, c) => {
      // An exported cell that began with a formula character carries a guard quote; drop it.
      const raw = (cells[c] ?? '').trim().replace(/^'(?=[=+\-@\t\r])/, '')
      if (!f || !raw) return
      if (f === 'gst_inclusive' || f === 'is_preferred') {
        const v = raw.toLowerCase()
        if (YES.has(v)) body[f] = true
        else if (NO.has(v)) body[f] = false
        else error ??= f
      } else body[f] = raw
    })
    const { patch, error: bad } = linkPatch(body)
    return {
      line: i + 2,
      sku: (body.sku as string | undefined) ?? null,
      supplier_sku: patch.supplier_sku ?? null,
      patch,
      error: error ?? bad ?? null,
    }
  })
  return { lines }
}
