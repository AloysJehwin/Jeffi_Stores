import ExcelJS from 'exceljs'
import { detectLayout } from '../catalog-export'
import { suggestColumns } from '../sheet'

// Price and stock for a seller without Konnect: the file the seller downloads from the JioMart portal, filled
// in place. Its columns were not found published, so the owner maps them from their own download once; rows
// whose SKU we know get our numbers, the rest stay as JioMart sent them.

export type JiomartFileField = 'sku' | 'quantity' | 'price' | 'mrp' | 'location'
export type JiomartFileMapping = Partial<Record<JiomartFileField, string | null>>

export const JIOMART_FILE_FIELDS: { key: JiomartFileField; label: string; required?: boolean; hint: string }[] = [
  { key: 'sku', label: 'SKU column', required: true, hint: 'Holds your SKU as JioMart knows it' },
  { key: 'quantity', label: 'Stock column', hint: 'Gets your stock less open orders and the buffer' },
  { key: 'price', label: 'Selling price column', hint: 'Gets your JioMart price, never above the MRP' },
  { key: 'mrp', label: 'MRP column', hint: 'Read to keep the price at or below it' },
  { key: 'location', label: 'Location column', hint: 'Optional: your first selling location (else the first in the file) gets your stock, the others 0' },
]

// The price is never picked for the owner: it changes what buyers pay.
export function suggestJiomartFileColumns(headers: string[]): JiomartFileMapping {
  return suggestColumns(headers, { sku: ['seller sku id', 'seller sku', 'sku id', 'sku'], quantity: ['inventory', 'stock', 'quantity', 'qty'], mrp: ['mrp'], location: ['location id', 'store code', 'location'] })
}

export function jiomartFileProblems(m: JiomartFileMapping, headers: string[]): string[] {
  const has = (h?: string | null) => !!h && headers.includes(h)
  const out: string[] = []
  if (!has(m.sku)) out.push('Pick the SKU column.')
  if (!has(m.quantity) && !has(m.price)) out.push('Pick the stock or the selling price column.')
  for (const k of ['quantity', 'price', 'mrp', 'location'] as const) if (m[k] && !has(m[k])) out.push(`This file has no "${m[k]}" column.`)
  return out
}

export interface JiomartUnit {
  quantity: number
  price: number | null
}

export interface JiomartFill {
  buffer: Buffer
  rows: number
  filled: number
  unmatched: number
  /** Rows whose price stayed as it was: above the file's MRP. */
  aboveMrp: string[]
}

const badFile = (message: string) => Object.assign(new Error(message), { status: 400 })
const num = (s: string) => {
  const n = Number(s.replace(/[^0-9.-]/g, ''))
  return s.trim() && Number.isFinite(n) ? n : null
}

/** The file's columns, rows and a sample per column, read the way the fill reads them. */
export async function inspectJiomartFile(buf: Buffer): Promise<{ headers: string[]; rows: number; samples: Record<string, string> }> {
  const wb = new ExcelJS.Workbook()
  try {
    await wb.xlsx.load(buf as any)
  } catch {
    throw badFile('Could not read the file. Upload the .xlsx file as JioMart gave it.')
  }
  const sheet = wb.worksheets.map(ws => ({ ws, layout: detectLayout(ws) })).filter(s => s.layout).sort((a, b) => b.layout!.headers.length - a.layout!.headers.length)[0]
  if (!sheet) throw badFile('No sheet in this file has a header row.')
  const { headers, headerRow } = sheet.layout!
  const samples: Record<string, string> = {}
  let rows = 0
  for (let r = headerRow + 1; r <= sheet.ws.rowCount; r++) {
    let filled = false
    headers.forEach((h, i) => {
      const v = String(sheet.ws.getRow(r).getCell(i + 1).text ?? '').trim()
      if (!v) return
      filled = true
      if (h && !samples[h]) samples[h] = v.slice(0, 60)
    })
    if (filled) rows++
  }
  return { headers: headers.filter(Boolean), rows, samples }
}

/** `units` is keyed by lower-cased SKU. One location carries the stock: `location`, else the first in the file; the
 * other locations' rows get 0, so the same pieces are never offered twice. */
export async function fillJiomartFile(buf: Buffer, mapping: JiomartFileMapping, units: Map<string, JiomartUnit>, location?: string | null): Promise<JiomartFill> {
  const wb = new ExcelJS.Workbook()
  try {
    await wb.xlsx.load(buf as any)
  } catch {
    throw badFile('Could not read the file. Upload the .xlsx file as JioMart gave it.')
  }
  const sheet = wb.worksheets.map(ws => ({ ws, layout: detectLayout(ws) })).filter(s => s.layout).sort((a, b) => b.layout!.headers.length - a.layout!.headers.length)[0]
  if (!sheet) throw badFile('No sheet in this file has a header row.')
  const { ws } = sheet
  const { headers, headerRow } = sheet.layout!
  const problems = jiomartFileProblems(mapping, headers)
  if (problems.length) throw badFile(problems.join(' '))
  const col = (h?: string | null) => (h ? headers.indexOf(h) + 1 : 0)
  const c = { sku: col(mapping.sku), quantity: col(mapping.quantity), price: col(mapping.price), mrp: col(mapping.mrp), location: col(mapping.location) }
  const text = (r: number, cc: number) => String(ws.getRow(r).getCell(cc).text ?? '').trim()
  const out: Omit<JiomartFill, 'buffer'> = { rows: 0, filled: 0, unmatched: 0, aboveMrp: [] }
  let carrier = c.location ? location || null : null
  if (c.location && !carrier) for (let r = headerRow + 1; r <= ws.rowCount && !carrier; r++) if (text(r, c.sku)) carrier = text(r, c.location) || null
  for (let r = headerRow + 1; r <= ws.rowCount; r++) {
    const sku = text(r, c.sku)
    if (!sku) continue
    if (c.location && carrier && text(r, c.location) && text(r, c.location) !== carrier) {
      if (c.quantity) {
        ws.getRow(r).getCell(c.quantity).value = 0
        ws.getRow(r).commit()
      }
      continue
    }
    out.rows++
    const unit = units.get(sku.toLowerCase())
    if (!unit) {
      out.unmatched++
      continue
    }
    const row = ws.getRow(r)
    if (c.quantity) row.getCell(c.quantity).value = Math.max(0, Math.floor(unit.quantity))
    if (c.price && unit.price != null) {
      const mrp = c.mrp ? num(text(r, c.mrp)) : null
      if (mrp != null && unit.price > mrp) out.aboveMrp.push(sku)
      else row.getCell(c.price).value = Math.round(unit.price * 100) / 100
    }
    row.commit()
    out.filled++
  }
  return { buffer: Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer), ...out }
}
