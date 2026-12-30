// Lines that are not sales or bills get a category, not a link: bank charges, interest, GST, TDS. Pure.
import type { BankCategory } from './types'
import { normText } from './normalize'

interface CatLine {
  channel: string
  description: string
  counterpartyKind: string
  counterpartyBrand: string | null
  creditPaise: number
}

const has = (text: string, re: RegExp) => re.test(` ${text} `)

export function autoCategory(l: CatLine): BankCategory | null {
  const text = normText(`${l.description} ${l.counterpartyBrand ?? ''}`)
  if (has(text, / TDS /)) return 'tds'
  if (l.channel === 'interest' || (l.creditPaise > 0 && has(text, / (INTEREST|INT PD|INT CR|SB INT) /))) return 'interest'
  if (l.channel === 'charges') return 'bank_charges'
  const gst = has(text, / (GST|CGST|SGST|IGST|GSTN|GSTIN) /)
  if (l.channel === 'tax' || l.counterpartyKind === 'tax_authority') return gst ? 'gst' : 'tax'
  // GST a bank adds to its own charges ("CGST ON SMS CHRG").
  if (gst && l.creditPaise === 0 && has(text, / (CHG|CHGS|CHRG|CHRGS|CHARGE|CHARGES) /)) return 'gst'
  return null
}
