import ExcelJS from 'exceljs'
import { detectLayout } from './catalog-export'
import { parseAmount, suggestColumns } from './sheet'

// Fills the inventory (or Trade Discount) file an AJIO seller downloads from Seller Central, in place:
// rows whose SKU is a mapped listing get our numbers, the rest stay as AJIO sent them.
// Unconfirmed: AJIO's column names, and that its discount columns take a percentage, so the owner picks.

export type AjioFileMapping = Partial<Record<'sku' | 'quantity' | 'discount' | 'mrp', string | null>>

export const AJIO_FILE_FIELDS = [
  { key: 'sku', label: 'SKU column', required: true, hint: 'Holds the SKU you mapped on the Listings tab' },
  { key: 'quantity', label: 'Inventory column', hint: 'Gets your stock less open orders and the buffer' },
  { key: 'discount', label: 'Discount % column', hint: 'Optional. Gets the percent off MRP that makes your price' },
  { key: 'mrp', label: 'MRP column', hint: 'Needed for the discount' },
]

// The discount is never picked for the owner: it changes the selling price.
export function suggestAjioFileColumns(headers: string[]): AjioFileMapping {
  return suggestColumns(headers, { sku: ['seller sku', 'vendor sku', 'sku', 'ean', 'jiocode'], quantity: ['inventory', 'quantity', 'stock', 'qty'], mrp: ['mrp'] })
}

export function ajioFileProblems(m: AjioFileMapping, headers: string[]): string[] {
  const has = (h?: string | null) => !!h && headers.includes(h)
  const out: string[] = []
  if (!has(m.sku)) out.push('Pick the SKU column.')
  if (!has(m.quantity) && !has(m.discount)) out.push('Pick the inventory or the discount column.')
  if (has(m.discount) && !has(m.mrp)) out.push('Pick the MRP column to work out the discount.')
  return out
}

/** The percent off MRP that sells at our price; never below zero. */
export const ajioDiscount = (mrp: number, price: number) => Math.max(0, Math.round((1 - price / mrp) * 10_000) / 100)

const badFile = (message: string) => Object.assign(new Error(message), { status: 400 })
const cellAt = (ws: ExcelJS.Worksheet, r: number, c: number) => String(ws.getRow(r).getCell(c).text ?? '').trim()

async function load(buf: Buffer) {
  const wb = new ExcelJS.Workbook()
  try {
    await wb.xlsx.load(buf as any)
  } catch {
    throw badFile('Could not read the file. Upload the .xlsx file as AJIO gave it.')
  }
  const sheets = wb.worksheets.flatMap(ws => {
    const layout = detectLayout(ws)
    return layout ? [{ ws, headers: layout.headers, headerRow: layout.headerRow }] : []
  })
  const best = sheets.sort((a, b) => b.headers.length - a.headers.length)[0]
  if (!best) throw badFile('No sheet in this file has a header row.')
  return { wb, ...best }
}

export async function inspectAjioFile(buf: Buffer): Promise<{ headers: string[]; rows: number; samples: Record<string, string> }> {
  const { ws, headers, headerRow } = await load(buf)
  const samples: Record<string, string> = {}
  let rows = 0
  for (let r = headerRow + 1; r <= ws.rowCount; r++) {
    let filled = false
    headers.forEach((h, i) => {
      const v = cellAt(ws, r, i + 1)
      if (!v) return
      filled = true
      if (h && !samples[h]) samples[h] = v.slice(0, 60)
    })
    if (filled) rows++
  }
  return { headers: headers.filter(Boolean), rows, samples }
}

export interface AjioUnit {
  quantity: number
  price: number | null
}

export interface AjioFill {
  buffer: Buffer
  rows: number
  filled: number
  unmatched: number
  noDiscount: number
}

/** `units` is keyed by lower-cased marketplace SKU. */
export async function fillAjioFile(buf: Buffer, mapping: AjioFileMapping, units: Map<string, AjioUnit>): Promise<AjioFill> {
  const { wb, ws, headers, headerRow } = await load(buf)
  const problems = ajioFileProblems(mapping, headers)
  if (problems.length) throw badFile(problems.join(' '))
  const col = (h?: string | null) => (h ? headers.indexOf(h) + 1 : 0)
  const sku = col(mapping.sku)
  const quantity = col(mapping.quantity)
  const discount = col(mapping.discount)
  const mrp = col(mapping.mrp)
  const out = { rows: 0, filled: 0, unmatched: 0, noDiscount: 0 }
  for (let r = headerRow + 1; r <= ws.rowCount; r++) {
    const key = cellAt(ws, r, sku).toLowerCase()
    if (!key) continue
    out.rows++
    const unit = units.get(key)
    if (!unit) {
      out.unmatched++
      continue
    }
    const row = ws.getRow(r)
    if (quantity) row.getCell(quantity).value = unit.quantity
    if (discount) {
      const max = parseAmount(cellAt(ws, r, mrp))
      if (max && max > 0 && unit.price != null) row.getCell(discount).value = ajioDiscount(max, unit.price)
      else out.noDiscount++
    }
    row.commit()
    out.filled++
  }
  return { buffer: Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer), ...out }
}
