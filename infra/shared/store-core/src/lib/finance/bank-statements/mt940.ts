import { StatementError, defuse } from './cells'
import { capLines, decimalPaise, emptyDraft, runBalances, setAccount, text, type DraftLine, type DraftStatement } from './structured'
import { isoDate } from './values'

// SWIFT MT940 customer statements (corporate net banking exports): :60F: opening, :61: entries with :86: narratives,
// :62F: closing. Several statements in one file are read as one run.

interface Field { tag: string; value: string }

function fieldsOf(body: string): Field[] {
  const out: Field[] = []
  for (const line of body.split('\n')) {
    const m = /^:(\d{2}[A-Z]?):(.*)$/.exec(line)
    if (m) out.push({ tag: m[1], value: m[2] })
    else if (out.length && line.trim() && line.trim() !== '-') out[out.length - 1].value += '\n' + line
  }
  return out
}

const yymmdd = (s: string) => isoDate(2000 + Number(s.slice(0, 2)), Number(s.slice(2, 4)), Number(s.slice(4, 6)))

function balanceOf(v: string): { paise: number; date: string | null; currency: string } | null {
  const m = /^([CD])(\d{6})([A-Z]{3})([\d,]+)/.exec(v.trim())
  const p = m && decimalPaise(m[4], true)
  if (!m || p == null) return null
  return { paise: m[1] === 'D' ? -p : p, date: yymmdd(m[2]), currency: m[3] }
}

// :61:YYMMDD[MMDD]<C|D|RC|RD>[funds]<amount><N|S|F><code><owner ref>[//<bank ref>] then supplementary details.
const ENTRY = /^(\d{6})(\d{4})?(RC|RD|EC|ED|C|D)([A-Z])?(\d[\d,]*)([NSF])([A-Z0-9]{3})([^\n]*)(?:\n([\s\S]*))?$/

interface Entry { line: DraftLine; type: string; details: string }

function entryOf(v: string): Entry | null {
  const m = ENTRY.exec(v.trim())
  if (!m) return null
  const valueDate = yymmdd(m[1])
  let txnDate = valueDate
  if (m[2] && valueDate) {
    // The entry date has no year: it is the value date's, unless the two straddle a new year.
    let y = Number(valueDate.slice(0, 4))
    const vm = Number(valueDate.slice(5, 7)), em = Number(m[2].slice(0, 2))
    if (vm === 1 && em === 12) y--
    else if (vm === 12 && em === 1) y++
    txnDate = isoDate(y, em, Number(m[2].slice(2, 4))) ?? valueDate
  }
  const amount = decimalPaise(m[5], true)
  if (!txnDate || amount == null || amount <= 0) return null
  // RC reverses a credit (money out); RD reverses a debit (money in).
  const debit = m[3] === 'D' || m[3] === 'ED' || m[3] === 'RC'
  const [owner, bank] = m[8].split('//')
  const ownerRef = owner.trim() && owner.trim().toUpperCase() !== 'NONREF' ? owner.trim() : ''
  return {
    type: m[7],
    details: (m[9] ?? '').replace(/\s+/g, ' ').trim(),
    line: {
      txnDate, valueDate, description: '',
      reference: text(ownerRef || (bank ?? '').trim(), 60) || null,
      debitPaise: debit ? amount : 0, creditPaise: debit ? 0 : amount, unsigned: false, balancePaise: null,
      raw: { ':61:': defuse(text(v.replace(/\n/g, ' '), 300)), type: m[7] },
    },
  }
}

export function parseMt940(input: string): DraftStatement {
  const d = emptyDraft('mt940')
  const src = input.replace(/\r\n?/g, '\n')
  // SWIFT envelopes: {1:F01<BIC12>…}{2:O940…}{4: … -}; the sender's BIC names the bank.
  const bic = /\{1:F0[1-9]([A-Z]{6}[A-Z0-9]{2})/.exec(src) ?? /\{2:O940\d{10}([A-Z]{6}[A-Z0-9]{2})/.exec(src)
  if (bic) d.bic = bic[1]
  const body = src.replace(/\{[1235]:[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g, '').replace(/\{4:\s*/g, '').replace(/-\}/g, '')
  const fields = fieldsOf(body)
  if (!fields.some(f => f.tag === '61')) {
    if (fields.some(f => f.tag === '20')) throw new StatementError('no_transactions', 'The MT940 file has no entries')
    throw new StatementError('unsupported_format', 'Not a readable MT940 file')
  }
  const entries: Entry[] = []
  let lastTag = ''
  let skipped = 0
  // One statement per account: a file that bundles several keeps the first account's messages.
  let account: string | null = null
  let elsewhere = false
  const others = new Set<string>()
  for (const f of fields) {
    if (f.tag === '25' || f.tag === '25P') {
      const acct = f.value.split('\n')[0].replace(/\s+/g, '')
      account ??= acct
      elsewhere = acct !== account
      if (elsewhere) others.add(acct)
    }
    if (elsewhere) { lastTag = f.tag; continue }
    switch (f.tag) {
      case '25': case '25P':
        setAccount(d, f.value.split('\n')[0])
        if (!d.text) d.text = f.value
        break
      case '60F': case '60M': {
        const b = balanceOf(f.value)
        if (b && d.openingPaise == null) { d.openingPaise = b.paise; d.currency ??= b.currency }
        break
      }
      case '61': {
        const e = entryOf(f.value)
        if (e) entries.push(e)
        else skipped++
        break
      }
      case '86': {
        const e = entries[entries.length - 1]
        if (lastTag === '61' && e) {
          // :86: is cut every 65 characters, often mid-word: the compact form joins the pieces back.
          const narrative = text(f.value.replace(/\n/g, ' '), 1000)
          e.line.description = narrative
          if (f.value.includes('\n')) e.line.compact = text(f.value.replace(/\n/g, ''), 1000)
          e.line.raw[':86:'] = defuse(narrative)
        }
        break
      }
      case '62F': case '62M': {
        const b = balanceOf(f.value)
        if (b) { d.closingPaise = b.paise; d.currency ??= b.currency; if (f.tag === '62F' && b.date) d.periodTo = b.date }
        break
      }
    }
    lastTag = f.tag
  }
  if (others.size) d.warnings.push(`The file holds statements for ${others.size + 1} accounts; only the first account was read`)
  if (skipped) d.warnings.push(`${skipped} MT940 entr${skipped > 1 ? 'ies' : 'y'} could not be read and ${skipped > 1 ? 'were' : 'was'} left out`)
  d.lines = entries.map(e => {
    if (!e.line.description) e.line.description = text([e.details, e.line.reference ?? '', e.type].filter(Boolean).join(' '), 1000)
    return e.line
  })
  capLines(d)
  runBalances(d)
  return d
}
