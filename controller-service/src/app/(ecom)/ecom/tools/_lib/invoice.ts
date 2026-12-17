import { splitTaxPaise } from './gst'
import { toPaise, toRupees } from './money'

export const STATES: { code: string; name: string }[] = [
  { code: '01', name: 'Jammu & Kashmir' }, { code: '02', name: 'Himachal Pradesh' }, { code: '03', name: 'Punjab' }, { code: '04', name: 'Chandigarh' },
  { code: '05', name: 'Uttarakhand' }, { code: '06', name: 'Haryana' }, { code: '07', name: 'Delhi' }, { code: '08', name: 'Rajasthan' },
  { code: '09', name: 'Uttar Pradesh' }, { code: '10', name: 'Bihar' }, { code: '11', name: 'Sikkim' }, { code: '12', name: 'Arunachal Pradesh' },
  { code: '13', name: 'Nagaland' }, { code: '14', name: 'Manipur' }, { code: '15', name: 'Mizoram' }, { code: '16', name: 'Tripura' },
  { code: '17', name: 'Meghalaya' }, { code: '18', name: 'Assam' }, { code: '19', name: 'West Bengal' }, { code: '20', name: 'Jharkhand' },
  { code: '21', name: 'Odisha' }, { code: '22', name: 'Chhattisgarh' }, { code: '23', name: 'Madhya Pradesh' }, { code: '24', name: 'Gujarat' },
  { code: '26', name: 'Dadra & Nagar Haveli and Daman & Diu' }, { code: '27', name: 'Maharashtra' }, { code: '29', name: 'Karnataka' }, { code: '30', name: 'Goa' },
  { code: '31', name: 'Lakshadweep' }, { code: '32', name: 'Kerala' }, { code: '33', name: 'Tamil Nadu' }, { code: '34', name: 'Puducherry' },
  { code: '35', name: 'Andaman & Nicobar Islands' }, { code: '36', name: 'Telangana' }, { code: '37', name: 'Andhra Pradesh' }, { code: '38', name: 'Ladakh' },
]

/** Format check only: 15 characters, a real state code, PAN-shaped middle, entity digit, Z, check character. */
const GSTIN = /^(\d{2})[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/
export function isGstin(raw: string): boolean {
  const m = GSTIN.exec(raw.trim().toUpperCase())
  return !!m && STATES.some(s => s.code === m[1])
}

/** The state a valid GSTIN starts with, or ''. */
export const stateOfGstin = (raw: string) => (isGstin(raw) ? raw.trim().slice(0, 2) : '')

export interface Line { desc: string; hsn: string; qty: number; rate: number; gst: number }
export interface LineTotal { taxable: number; tax: number; total: number }
export interface InvoiceTotals { lines: LineTotal[]; taxable: number; cgst: number; sgst: number; igst: number; tax: number; total: number }

/** Each line is taxed on its own and rounded to paise; the CGST/SGST halves are taken from the summed tax. */
export function computeInvoice(lines: Line[], interstate: boolean): InvoiceTotals {
  const rows = lines.map(l => {
    const qty = Number.isFinite(l.qty) && l.qty > 0 ? l.qty : 0
    const rate = Number.isFinite(l.rate) && l.rate > 0 ? l.rate : 0
    const gst = Number.isFinite(l.gst) && l.gst > 0 ? l.gst : 0
    const taxable = toPaise(qty * rate)
    return { taxable, tax: Math.round((taxable * gst) / 100) }
  })
  const taxable = rows.reduce((s, r) => s + r.taxable, 0)
  const tax = rows.reduce((s, r) => s + r.tax, 0)
  const parts = splitTaxPaise(tax, interstate)
  return {
    lines: rows.map(r => ({ taxable: toRupees(r.taxable), tax: toRupees(r.tax), total: toRupees(r.taxable + r.tax) })),
    taxable: toRupees(taxable),
    cgst: toRupees(parts.cgst),
    sgst: toRupees(parts.sgst),
    igst: toRupees(parts.igst),
    tax: toRupees(tax),
    total: toRupees(taxable + tax),
  }
}
