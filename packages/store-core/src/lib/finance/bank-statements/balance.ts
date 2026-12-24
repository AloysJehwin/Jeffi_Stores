// Running balance checks: which side an unsigned amount is on, whether each balance follows from the one before,
// and the opening / closing balance when the statement does not print them. Files may list newest first.

export interface Money {
  index: number
  txnDate: string
  description: string
  debitPaise: number
  creditPaise: number
  balancePaise: number | null
}

export interface Settled {
  openingPaise: number | null
  closingPaise: number | null
  warnings: string[]
}

const DR_HINT = /^(?:TO|DR)\b|\bTO (?:TRANSFER|TRF|CLG)\b|\/DR\/|[-\s]DR[-\s/]|\bDEBIT\b|\bWITHDRAWAL\b|\bWDL\b|\bATM\b|\bPOS\b|\bCHRGS?\b|\bCHARGES?\b|\bPURCHASE\b/
const CR_HINT = /^(?:BY|CR)\b|\bBY (?:TRANSFER|TRF|CLG|CASH)\b|\/CR\/|[-\s]CR[-\s/]|\bCREDIT\b|\bDEPOSIT\b|\bINT(?:EREST)?\.? ?(?:PD|PAID|CR)\b|\bREFUND\b|\bREVERSAL\b|\bSALARY\b/

const net = (l: Money) => l.creditPaise - l.debitPaise
const amountOf = (l: Money) => l.creditPaise || l.debitPaise

function list(ns: number[]): string {
  const shown = ns.slice(0, 5).join(', ')
  return ns.length > 5 ? `${shown} (${ns.length} in all)` : shown
}

export const rupees = (p: number): string =>
  (p < 0 ? '-' : '') + (Math.abs(p) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function setSide(l: Money, side: 'dr' | 'cr') {
  const a = amountOf(l)
  if (side === 'dr') { l.debitPaise = a; l.creditPaise = 0 } else { l.creditPaise = a; l.debitPaise = 0 }
}

// Breaks in the chain of balances: each printed balance should equal the previous one plus this line.
function breaks(seq: Money[], opening: number | null): number[] {
  const out: number[] = []
  let running = opening
  for (const l of seq) {
    const expected = running == null ? null : running + net(l)
    if (l.balancePaise != null && expected != null && Math.abs(l.balancePaise - expected) > 1) out.push(l.index)
    running = l.balancePaise ?? expected
  }
  return out
}

function newestFirst(lines: Money[], opening: number | null): boolean {
  const first = lines[0].txnDate, last = lines[lines.length - 1].txnDate
  if (first !== last) return first > last
  const fwd = breaks(lines, opening).length
  const back = breaks([...lines].reverse(), opening).length
  return back < fwd
}

// unsigned[i]: line i carried an amount without a Dr/Cr marker; it was read as a credit until the balance says otherwise.
export function settle(lines: Money[], unsigned: boolean[], opening: number | null, closing: number | null): Settled {
  const warnings: string[] = []
  if (!lines.length) return { openingPaise: opening, closingPaise: closing, warnings }
  const reversed = newestFirst(lines, opening)
  const order = lines.map((_, i) => i)
  if (reversed) order.reverse()
  const seq = order.map(i => lines[i])

  let guessed = 0
  let running = opening
  order.forEach((li, k) => {
    const l = lines[li]
    if (unsigned[li]) {
      // The balance after this line: printed, or read back from the next line when only that one shows it.
      const next = seq[k + 1]
      const after = l.balancePaise
        ?? (next && next.balancePaise != null && !unsigned[order[k + 1]] ? next.balancePaise - net(next) : null)
      const d = running != null && after != null ? after - running : null
      if (d != null && d === -amountOf(l)) setSide(l, 'dr')
      else if (d != null && d === amountOf(l)) setSide(l, 'cr')
      else {
        const u = l.description.toUpperCase()
        const dr = DR_HINT.test(u), cr = CR_HINT.test(u)
        if (dr !== cr) setSide(l, dr ? 'dr' : 'cr')
        else guessed++
      }
    }
    running = l.balancePaise ?? (running == null ? null : running + net(l))
  })
  if (guessed) warnings.push(`${guessed} line${guessed > 1 ? 's have' : ' has'} an amount with no Dr/Cr mark and no balance to tell; read as deposits`)

  if (opening == null) {
    const first = seq[0]
    if (first.balancePaise != null) opening = first.balancePaise - net(first)
  }
  const lastBal = [...seq].reverse().find(l => l.balancePaise != null)?.balancePaise ?? null
  const total = seq.reduce((s, l) => s + net(l), 0)
  let closingOff = false
  if (closing == null) closing = lastBal ?? (opening != null && seq.every(l => l.balancePaise == null) ? opening + total : null)
  else if (lastBal != null && seq[seq.length - 1].balancePaise != null && Math.abs(lastBal - closing) > 1) {
    closingOff = true
    warnings.push(`The closing balance printed (${rupees(closing)}) differs from the last line's balance (${rupees(lastBal)})`)
  }

  const broken = breaks(seq, opening)
  if (broken.length) warnings.push(`The balance does not follow on from the line before at line ${list(broken)}`)
  if (opening != null && closing != null && !broken.length && !closingOff && Math.abs(opening + total - closing) > 1) {
    warnings.push(`Opening balance plus the lines (${rupees(opening + total)}) does not match the closing balance (${rupees(closing)})`)
  }
  return { openingPaise: opening, closingPaise: closing, warnings }
}
