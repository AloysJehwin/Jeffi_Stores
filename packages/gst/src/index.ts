export * from './states'

export interface GSTBreakdown {
  taxableAmount: number
  cgst: number
  sgst: number
  igst: number
  totalTax: number
}

/** Round a currency/percentage value to 2 decimal places without IEEE 754 drift. */
export function round2(n: number): number {
  return parseFloat(n.toFixed(2))
}

export function calculateGST(inclusivePrice: number, gstRate: number, isIGST: boolean): GSTBreakdown {
  if (gstRate <= 0) {
    return { taxableAmount: inclusivePrice, cgst: 0, sgst: 0, igst: 0, totalTax: 0 }
  }

  const taxableAmount = Math.round((inclusivePrice / (1 + gstRate / 100)) * 100) / 100
  const totalTax = Math.round((inclusivePrice - taxableAmount) * 100) / 100

  if (isIGST) {
    return { taxableAmount, cgst: 0, sgst: 0, igst: totalTax, totalTax }
  }

  const halfTax = Math.round((totalTax / 2) * 100) / 100
  // Ensure cgst + sgst = totalTax exactly (handle rounding)
  const cgst = halfTax
  const sgst = Math.round((totalTax - halfTax) * 100) / 100

  return { taxableAmount, cgst, sgst, igst: 0, totalTax }
}

export function getFinancialYear(date: Date = new Date()): string {
  const year = date.getFullYear()
  const month = date.getMonth() // 0-indexed, so March = 2, April = 3
  // Financial year starts April 1
  const fyStart = month >= 3 ? year : year - 1
  const fyEnd = fyStart + 1
  const startShort = String(fyStart).slice(2)
  const endShort = String(fyEnd).slice(2)
  return `${startShort}-${endShort}`
}

export function generateInvoiceNumber(prefix: string, fy: string, seq: number): string {
  const paddedSeq = String(seq).padStart(3, '0')
  return `${prefix}/${fy}/${paddedSeq}`
}

export * from './e-invoice'
export * from './simple-tax'
export * from './order-address'
export * from './order-tax'
export * from './export'
