// GS1 identifiers: GTIN-8, UPC (12), EAN (13), GTIN-14, checked by their last digit.

export type GtinType = 'gtin8' | 'upc' | 'ean' | 'gtin14'

export function cleanGtin(raw: string | null | undefined): string {
  return String(raw ?? '').replace(/[\s-]/g, '')
}

/** The check digit is valid and the length is a GS1 one. */
export function validGtin(raw: string | null | undefined): boolean {
  const s = cleanGtin(raw)
  if (!/^\d+$/.test(s) || ![8, 12, 13, 14].includes(s.length)) return false
  if (/^0+$/.test(s)) return false
  const digits = s.split('').map(Number)
  const check = digits.pop()!
  const sum = digits.reverse().reduce((acc, d, i) => acc + d * (i % 2 === 0 ? 3 : 1), 0)
  return (10 - (sum % 10)) % 10 === check
}

export function gtinType(raw: string | null | undefined): GtinType | null {
  const s = cleanGtin(raw)
  if (!validGtin(s)) return null
  return s.length === 8 ? 'gtin8' : s.length === 12 ? 'upc' : s.length === 13 ? 'ean' : 'gtin14'
}
