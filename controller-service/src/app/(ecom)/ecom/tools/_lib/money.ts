// Shared money helpers for the free tools. Amounts are summed in paise (integers) so the totals never drift.

const INR = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** ₹1,23,456.00 (Indian grouping, whatever the page language). */
export const inr = (rupees: number) => INR.format(rupees)

export const toPaise = (rupees: number) => Math.round(rupees * 100)
export const toRupees = (paise: number) => paise / 100

/** Reads a typed number; blank or unreadable gives NaN. */
export function parseNum(raw: string): number {
  const s = raw.replace(/,/g, '').trim()
  return s === '' ? NaN : Number(s)
}

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']

function below1000(n: number): string {
  const parts: string[] = []
  if (n >= 100) parts.push(`${ONES[Math.floor(n / 100)]} Hundred`)
  const r = n % 100
  if (r > 0) parts.push(r < 20 ? ONES[r] : `${TENS[Math.floor(r / 10)]}${r % 10 ? ` ${ONES[r % 10]}` : ''}`)
  return parts.join(' ')
}

/** A whole number in the Indian system: crore, lakh, thousand, hundred. */
export function wholeInWords(n: number): string {
  if (n === 0) return 'Zero'
  const parts: string[] = []
  const crore = Math.floor(n / 10000000)
  let rest = n % 10000000
  if (crore) parts.push(`${wholeInWords(crore)} Crore`)
  const lakh = Math.floor(rest / 100000)
  rest %= 100000
  if (lakh) parts.push(`${below1000(lakh)} Lakh`)
  const thousand = Math.floor(rest / 1000)
  rest %= 1000
  if (thousand) parts.push(`${below1000(thousand)} Thousand`)
  if (rest) parts.push(below1000(rest))
  return parts.join(' ')
}

/** "Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six and Fifty Paise Only". */
export function amountInWords(rupees: number): string {
  const paiseTotal = Math.round(Math.abs(rupees) * 100)
  const whole = Math.floor(paiseTotal / 100)
  const paise = paiseTotal % 100
  const head = `Rupees ${wholeInWords(whole)}`
  return paise ? `${head} and ${wholeInWords(paise)} Paise Only` : `${head} Only`
}
