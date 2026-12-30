// Amounts, dates and account numbers as Indian statements print them. Amounts come back as integer paise.

export interface Amount { paise: number; mark: 'cr' | 'dr' | null }

const BLANKISH = /^(?:-+|—|nil|na|n\/a|null|none)$/i

// 1,23,456.78 | 1234.5 | ₹ 1,234.00 | 1,234.00 Cr | (1,234.00) | -1,234.00 | 1,234.00- | 1.5e3 (a spreadsheet number)
export function parseAmount(cell: string | null | undefined): Amount | null {
  if (cell == null) return null
  let s = String(cell).trim()
  if (!s) return null
  if (BLANKISH.test(s)) return { paise: 0, mark: null }
  if (s.length > 40) return null
  let mark: Amount['mark'] = null
  const suffix = s.match(/\s*\(?(cr|dr|c|d)\.?\)?\s*$/i)
  if (suffix && suffix.index! > 0 && /\d/.test(s.slice(0, suffix.index))) {
    mark = suffix[1].toLowerCase().startsWith('c') ? 'cr' : 'dr'
    s = s.slice(0, suffix.index).trim()
  } else {
    const prefix = s.match(/^\(?(cr|dr)\b\.?\)?\s*/i)
    if (prefix) {
      mark = prefix[1].toLowerCase() === 'cr' ? 'cr' : 'dr'
      s = s.slice(prefix[0].length).trim()
    }
  }
  s = s.replace(/^(?:₹|rs\.?|inr)\s*/i, '').replace(/\s*(?:inr|₹)$/i, '').trim()
  let negative = false
  if (/^\(.*\)$/.test(s)) { negative = true; s = s.slice(1, -1).trim() }
  if (/^[+-]/.test(s)) { negative = negative !== (s[0] === '-'); s = s.slice(1).trim() }
  else if (/-$/.test(s)) { negative = !negative; s = s.slice(0, -1).trim() }
  s = s.replace(/^(?:₹|rs\.?|inr)\s*/i, '')
  let paise: number
  if (/^\d+(?:\.\d+)?e[+-]?\d+$/i.test(s)) {
    const n = Number(s)
    if (!Number.isFinite(n) || Math.abs(n) > 1e13) return null
    paise = Math.round(n * 100)
  } else {
    const plain = s.replace(/[,\s]/g, '')
    const m = plain.match(/^(\d{0,15})(?:\.(\d*))?$/)
    if (!m || (!m[1] && !m[2])) return null
    // Separators must sit where Indian or western grouping puts them.
    if (s.includes(',') && !/^\d{1,3}(?:,\d{2,3})*(?:\.\d*)?$/.test(s.replace(/\s/g, ''))) return null
    const whole = Number(m[1] || '0')
    const frac = (m[2] || '').padEnd(3, '0')
    paise = whole * 100 + Number(frac.slice(0, 2)) + (Number(frac[2]) >= 5 ? 1 : 0)
  }
  if (negative && paise) paise = -paise
  return { paise, mark }
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
  january: 1, february: 2, march: 3, april: 4, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
}

const pad = (n: number) => String(n).padStart(2, '0')

export function isoDate(y: number, m: number, d: number): string | null {
  if (y < 100) y += y < 70 ? 2000 : 1900
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1) return null
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate()
  if (d > days) return null
  return `${y}-${pad(m)}-${pad(d)}`
}

export type DateOrder = 'dmy' | 'mdy'

// Excel's 1900 system, for a date column a spreadsheet kept as plain numbers.
export function excelSerialDate(n: number): string | null {
  if (!(n > 20000 && n < 80000)) return null
  const ms = Date.UTC(1899, 11, 30) + Math.floor(n) * 86400000
  const d = new Date(ms)
  return isoDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())
}

export function parseDate(cell: string | null | undefined, order: DateOrder = 'dmy', serials = false): string | null {
  if (cell == null) return null
  let s = String(cell).trim()
  if (!s || s.length > 40) return null
  s = s.replace(/\s*\([^)]{0,24}\)$/, '').replace(/[T ]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?\s*(?:am|pm)?(?:\s*(?:z|[+-]\d{2}:?\d{2}|ist|utc))?$/i, '').trim()
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/)
  if (m) return isoDate(+m[1], +m[2], +m[3])
  m = s.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})$/)
  if (m) return order === 'mdy' ? isoDate(+m[3], +m[1], +m[2]) : isoDate(+m[3], +m[2], +m[1])
  m = s.match(/^(\d{1,2})[-/. ]?([a-z]{3,9})[-/. ,]*(\d{4}|\d{2})$/i)
  if (m && MONTHS[m[2].toLowerCase()]) return isoDate(+m[3], MONTHS[m[2].toLowerCase()], +m[1])
  m = s.match(/^([a-z]{3,9})[-/. ]?(\d{1,2})(?:st|nd|rd|th)?,?[-/. ]*(\d{4}|\d{2})$/i)
  if (m && MONTHS[m[1].toLowerCase()]) return isoDate(+m[3], MONTHS[m[1].toLowerCase()], +m[2])
  m = s.match(/^(\d{4})(\d{2})(\d{2})$/)
  const compact = m && isoDate(+m[1], +m[2], +m[3]) // yyyymmdd, else ddmmyyyy below
  if (compact) return compact
  m = s.match(/^(\d{2})(\d{2})(\d{4})$/)
  if (m) return isoDate(+m[3], +m[2], +m[1])
  if (serials && /^\d{5}(?:\.\d+)?$/.test(s)) return excelSerialDate(Number(s))
  return null
}

const DATE_IN_TEXT = /\b(\d{4}-\d{2}-\d{2}|\d{1,2}[-/. ](?:\d{1,2}|[a-z]{3,9})[-/. ,]*(?:\d{4}|\d{2})|[a-z]{3,9} \d{1,2},? \d{4})\b/gi

// Dates written inside a line of text, in order ("Statement From : 01/04/2024 To : 30/04/2024").
export function datesIn(text: string, order: DateOrder = 'dmy'): string[] {
  const out: string[] = []
  for (const m of text.slice(0, 400).matchAll(DATE_IN_TEXT)) {
    const d = parseDate(m[1], order)
    if (d) out.push(d)
  }
  return out
}

// Only the last four digits of an account number are ever kept.
export function maskAccount(raw: string | null | undefined): string | null {
  if (!raw) return null
  const s = String(raw).replace(/[\s-]/g, '')
  if (!/^[0-9xX*]{6,30}$/.test(s)) return null
  const tail = s.match(/(\d+)$/)
  if (!tail) return null
  return 'XXXX' + tail[1].slice(-4)
}
