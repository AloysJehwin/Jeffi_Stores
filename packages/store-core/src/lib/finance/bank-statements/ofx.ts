import { MAX_ROWS, StatementError, defuse } from './cells'
import { capLines, decimalPaise, emptyDraft, setAccount, text, type DraftStatement } from './structured'
import { isoDate } from './values'

// OFX / QFX (Money, Quicken): SGML 1.x, where leaf tags are never closed, or XML 2.x. Read with patterns, never
// as markup to execute. Only the ledger balance is given, so the opening one is worked back from it.

const leaf = (block: string, tag: string): string => {
  const m = new RegExp(`<${tag}>([^<\\r\\n]*)`, 'i').exec(block)
  return m ? m[1].trim() : ''
}

// indexOf-style search, so a file of unclosed tags costs one pass, not one per tag.
const aggregate = (src: string, tag: string): string => {
  const open = src.search(new RegExp(`<${tag}>`, 'i'))
  if (open < 0) return ''
  const rest = src.slice(open + tag.length + 2)
  const close = rest.search(new RegExp(`</${tag}>`, 'i'))
  return close < 0 ? '' : rest.slice(0, close)
}

const ofxDate = (s: string) => {
  const m = /^(\d{4})(\d{2})(\d{2})/.exec(s)
  return m ? isoDate(+m[1], +m[2], +m[3]) : null
}

const unescape = (s: string) => s.replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&apos;/gi, "'").replace(/&amp;/gi, '&')

export function parseOfx(input: string): DraftStatement {
  const src = input.replace(/\r\n?/g, '\n')
  const blocks = src.split(/<STMTTRN>/i).slice(1).map(p => {
    const end = p.search(/<\/STMTTRN>/i)
    return end < 0 ? p : p.slice(0, end)
  })
  if (!blocks.length) {
    if (/<BANKTRANLIST>/i.test(src)) throw new StatementError('no_transactions', 'The OFX file has no transactions')
    throw new StatementError('unsupported_format', 'Not an OFX bank statement')
  }
  if (blocks.length > MAX_ROWS) throw new StatementError('unreadable', 'The file has too many transactions')
  const d = emptyDraft('ofx')
  const from = aggregate(src, 'BANKACCTFROM') || aggregate(src, 'CCACCTFROM')
  setAccount(d, leaf(from, 'ACCTID'))
  const bankId = leaf(from, 'BANKID').toUpperCase()
  if (/^[A-Z]{4}0[A-Z0-9]{6}$/.test(bankId)) d.ifsc = bankId
  d.currency = leaf(src, 'CURDEF').toUpperCase() || null
  d.text = [unescape(leaf(aggregate(src, 'FI'), 'ORG')), bankId].filter(Boolean).join('\n')
  const list = aggregate(src, 'BANKTRANLIST')
  d.periodFrom = ofxDate(leaf(list, 'DTSTART'))
  d.periodTo = ofxDate(leaf(list, 'DTEND'))
  const ledger = aggregate(src, 'LEDGERBAL')
  d.closingPaise = decimalPaise(leaf(ledger, 'BALAMT'))

  let skipped = 0
  for (const b of blocks) {
    const txnDate = ofxDate(leaf(b, 'DTPOSTED')) ?? ofxDate(leaf(b, 'DTUSER'))
    const amount = decimalPaise(leaf(b, 'TRNAMT'))
    if (!txnDate || !amount) { skipped++; continue }
    const name = text(unescape(leaf(b, 'NAME') || leaf(aggregate(b, 'PAYEE'), 'NAME')), 300)
    const memo = text(unescape(leaf(b, 'MEMO')), 1000)
    // NAME is often a cut-down copy of the narration that MEMO holds whole.
    const description = text(!name ? memo : !memo || memo.toUpperCase().includes(name.toUpperCase()) ? memo || name : `${name} ${memo}`, 1000)
    const reference = text(leaf(b, 'CHECKNUM') || leaf(b, 'REFNUM'), 60) || null
    const raw: Record<string, string> = {}
    for (const tag of ['TRNTYPE', 'DTPOSTED', 'TRNAMT', 'FITID', 'CHECKNUM', 'REFNUM', 'NAME', 'MEMO']) {
      const v = leaf(b, tag)
      if (v) raw[tag] = defuse(text(unescape(v), 300))
    }
    d.lines.push({
      txnDate, valueDate: null, description: description || text(leaf(b, 'TRNTYPE')), reference,
      debitPaise: amount < 0 ? -amount : 0, creditPaise: amount > 0 ? amount : 0, unsigned: false, balancePaise: null, raw,
    })
  }
  if (skipped) d.warnings.push(`${skipped} OFX transaction${skipped > 1 ? 's' : ''} without a date or amount ${skipped > 1 ? 'were' : 'was'} left out`)
  capLines(d)
  if (d.closingPaise != null) {
    d.openingPaise = d.closingPaise - d.lines.reduce((s, l) => s + l.creditPaise - l.debitPaise, 0)
    const asOf = ofxDate(leaf(ledger, 'DTASOF'))
    const lastDate = d.lines.reduce((m, l) => (l.txnDate > m ? l.txnDate : m), '')
    if (asOf && lastDate && asOf < lastDate) d.warnings.push('The ledger balance is dated before the last transaction; the opening balance may be off')
  }
  return d
}
