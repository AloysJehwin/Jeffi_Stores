import { keep } from './cells'
import { datesIn, maskAccount, parseAmount, type DateOrder } from './values'

// Statement facts printed above and below the table: account, IFSC, holder, period, balances.
export interface StatementMeta {
  accountNumberMasked: string | null
  accountDigits: string | null // the full number as printed, only to scrub it from narrations; never returned
  ifsc: string | null
  accountHolder: string | null
  currency: string | null
  periodFrom: string | null
  periodTo: string | null
  openingPaise: number | null
  closingPaise: number | null
  text: string // preamble and footer lines, for bank detection
}

const ACCOUNT = /(?:\baccount|\ba\/c|\bacct|\bac)\s*\.?\s*(?:no|number|num|#)\.?\s*(?:[:\-]\s*)?([0-9xX*][0-9xX*\s-]{4,26}[0-9xX*])/i
const ACCOUNT_LOOSE = /(?:statement of account|account|a\/c)\s*[:\-]\s*([0-9xX*][0-9xX*\s-]{4,26}[0-9xX*])/i
// "Statement for A/c 1234567890 Between …" (Karnataka Bank), "Statement for A/c XXXXXX1234 for the period …" (Canara).
const ACCOUNT_FOR = /\b(?:for|of)\s+(?:your\s+)?(?:a\/c|account)\s*(?:no\.?|number)?\s*[:\-]?\s*([0-9xX*][0-9xX*-]{4,26}[0-9xX*])\b/i
const IFSC = /\b([A-Z]{4}0[A-Z0-9]{6})\b/
const HOLDER = /(?:account\s*holder(?:'s)?\s*name|a\/c\s*holder(?:'s)?\s*name|account\s*name|a\/c\s*name|customer\s*name|name\s*of\s*(?:the\s*)?(?:customer|account\s*holder)|account\s*holder|^name|^to)\s*[:\-]\s*(.+)$/i
const HOLDER_STOP = /\s+(?:account|a\/c|acct|ifsc|ifs code|branch|address|customer id|cif|cust id|date|period|statement|micr|mobile|phone|email|currency|nominee|joint)\b.*$/i
// Money has paise ("1,234.00"); a bare integer counts only at the end of the line, so a date's day never reads as a balance.
const AMOUNT_AFTER = String.raw`\s*(?:\(\s*inr\s*\)|inr|rs\.?|₹)?\s*[:\-]?\s*(?:inr|rs\.?|₹)?\s*([-(]?\d[\d,]*\.\d{1,2}\)?(?:\s*(?:cr|dr)\b\.?)?|[-(]?\d[\d,]*\)?(?:\s*(?:cr|dr)\b\.?)?(?=\s*$))`
// "Opening Balance on 01-12-25: 1,000.00" (SBI YONO), "Balance on 1 Jul 2023 : 1,23,456.78" (SBI .xls).
const ON_DATE = String.raw`(?:\s*(?:as\s*)?on\s*[^:]{0,30}?)?`
const OPEN_BAL = new RegExp(String.raw`(?:opening\s*bal(?:ance)?${ON_DATE}|balance\s*b\/?f|brought\s*forward|balance\s*(?:as\s*)?on\s*[^:]{0,30}?)` + AMOUNT_AFTER, 'i')
const CLOSE_BAL = new RegExp(String.raw`(?:closing\s*bal(?:ance)?${ON_DATE}|balance\s*c\/?f|carried\s*forward)` + AMOUNT_AFTER, 'i')
const BAL_AS_ON = new RegExp(String.raw`balance\s*as\s*on\s*[^:]{0,30}?` + AMOUNT_AFTER, 'i')

function amountOf(s: string | undefined): number | null {
  if (!s) return null
  const a = parseAmount(s)
  if (!a) return null
  return a.mark === 'dr' ? -Math.abs(a.paise) : a.mark === 'cr' ? Math.abs(a.paise) : a.paise
}

// A summary laid out as a label row over a value row ("Opening Balance | Dr Count | … | Closing Bal").
function labelledBelow(rows: string[][], label: RegExp): number | null {
  for (let r = 0; r + 1 < rows.length; r++) {
    const i = rows[r].findIndex(c => label.test(c) && !/\d/.test(c))
    if (i < 0) continue
    const v = amountOf(rows[r + 1][i])
    if (v != null) return v
  }
  return null
}

// A label cell and its value cell read as "Label : value", the way a printed line has them.
function metaLine(row: string[]): string {
  const cells = row.filter(Boolean)
  const out: string[] = []
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i]
    const label = i + 1 < cells.length && c.length <= 40 && !/\d/.test(c) && !/[:\-]\s*$/.test(c) && /[a-z]{3}/i.test(c)
    if (label && !/^[:\-]/.test(cells[i + 1])) { out.push(`${c} : ${cells[i + 1]}`); i++ } else out.push(c)
  }
  return out.join(' ')
}

export function readMeta(preamble: string[][], footer: string[][], order: DateOrder = 'dmy'): StatementMeta {
  const meta: StatementMeta = {
    accountNumberMasked: null, accountDigits: null, ifsc: null, accountHolder: null, currency: null,
    periodFrom: null, periodTo: null, openingPaise: null, closingPaise: null, text: '',
  }
  const head = preamble.slice(0, 120).map(metaLine).filter(Boolean)
  const tail = footer.slice(0, 80).map(metaLine).filter(Boolean)
  meta.text = [...head, ...tail].join('\n')
  for (const line of head) {
    if (!meta.accountDigits) {
      const m = ACCOUNT.exec(line) ?? (/\bifs|\bbranch\b/i.test(line) ? null : ACCOUNT_LOOSE.exec(line) ?? ACCOUNT_FOR.exec(line))
      const masked = m && maskAccount(m[1])
      if (masked) { meta.accountNumberMasked = masked; meta.accountDigits = m![1].replace(/[\s-]/g, '') }
    }
    if (!meta.ifsc || /\bifs/i.test(line)) {
      const m = IFSC.exec(line.toUpperCase())
      if (m && (!meta.ifsc || /\bifs/i.test(line))) meta.ifsc = m[1]
    }
    if (!meta.accountHolder) {
      const m = HOLDER.exec(line)
      const name = m && keep(m[1].replace(HOLDER_STOP, '').replace(/^m\/s\.?\s*/i, ''), 120)
      if (name && /[a-z]{2}/i.test(name) && !/^\d/.test(name)) meta.accountHolder = name
    }
    if (!meta.currency) {
      const m = /\bcurrency\s*[:\-]?\s*([A-Z]{3})\b/i.exec(line)
      if (m) meta.currency = m[1].toUpperCase()
    }
    if (!meta.periodFrom && /period|statement\s*(?:from|date)|\bfrom\b|between|duration/i.test(line)) {
      const d = datesIn(line, order)
      if (d.length >= 2) { [meta.periodFrom, meta.periodTo] = d[0] <= d[1] ? [d[0], d[1]] : [d[1], d[0]] }
    }
    if (!meta.periodFrom && /\b(?:start|from)\s*date\b/i.test(line)) meta.periodFrom = datesIn(line, order)[0] ?? null
    if (!meta.periodTo && /\b(?:end|to)\s*date\b/i.test(line)) meta.periodTo = datesIn(line, order).slice(-1)[0] ?? null
    if (meta.openingPaise == null) meta.openingPaise = amountOf(OPEN_BAL.exec(line)?.[1])
    if (meta.closingPaise == null) meta.closingPaise = amountOf(CLOSE_BAL.exec(line)?.[1])
  }
  for (const line of tail) {
    if (meta.openingPaise == null) meta.openingPaise = amountOf(OPEN_BAL.exec(line)?.[1]) ?? null
    meta.closingPaise = amountOf(CLOSE_BAL.exec(line)?.[1]) ?? amountOf(BAL_AS_ON.exec(line)?.[1]) ?? meta.closingPaise
  }
  meta.openingPaise ??= labelledBelow(footer, /^opening\s*bal/i) ?? labelledBelow(preamble, /^opening\s*bal/i)
  meta.closingPaise ??= labelledBelow(footer, /^closing\s*bal/i) ?? labelledBelow(preamble, /^closing\s*bal/i)
  return meta
}
