// Scores one finance record against one bank line. Pure; amounts in paise.
//   sure     the UTR (or a record id) is in the line and the amount is exact → linked automatically
//   likely   exact amount, inside the record's date window, and the name, brand or VPA agrees → one-click suggestion
//   possible exact amount inside the window, nothing else agrees → listed in the drawer only
import type { BankCandidate, Direction, MatchReason, ScoredCandidate } from './types'
import { compact, daysBetween, nameScore, normUtr } from './normalize'

export interface MatchLine {
  txnDate: string
  valueDate: string | null
  description: string
  reference: string | null
  debitPaise: number
  creditPaise: number
  channel: string
  utr: string | null
  counterparty: string | null
  counterpartyVpa: string | null
  counterpartyKind: string
  counterpartyBrand: string | null
  matchedPaise: number
}

export interface PreparedLine extends MatchLine {
  direction: Direction
  /** Amount not yet linked. */
  open: number
  /** Narration, reference and UTR as letters and digits: where ids and brands are looked for. */
  hay: string
  utrKey: string | null
}

export function prepareLine(l: MatchLine): PreparedLine {
  const direction: Direction = l.creditPaise > 0 ? 'credit' : 'debit'
  const amount = direction === 'credit' ? l.creditPaise : l.debitPaise
  return {
    ...l,
    direction,
    open: Math.max(0, amount - (l.matchedPaise || 0)),
    hay: compact(`${l.description} ${l.reference ?? ''} ${l.utr ?? ''} ${l.counterparty ?? ''}`),
    utrKey: normUtr(l.utr, 8),
  }
}

const RAILS = ['neft', 'rtgs', 'imps', 'transfer']
const METHOD_CHANNELS: Record<string, string[]> = {
  bank_transfer: RAILS,
  neft: RAILS,
  rtgs: RAILS,
  imps: RAILS,
  upi: ['upi'],
  cheque: ['cheque'],
  cash: ['cash', 'atm'],
  card: ['card'],
}

const KIND_OF: Partial<Record<BankCandidate['type'], string>> = {
  razorpay_settlement: 'payment_gateway',
  route_payout: 'payment_gateway',
  marketplace_settlement: 'marketplace',
  amazon_settlement: 'marketplace',
  order: 'courier_cod',
}

// A ref printed inside a narration counts only when it can't be a stray number.
const refUsable = (k: string) => k.length >= 8 && (/[A-Z]/.test(k) ? /\d/.test(k) : k.length >= 10)

export function idHit(l: PreparedLine, c: BankCandidate): 'utr' | 'reference' | null {
  const u = normUtr(c.utr, 8)
  if (u && (l.utrKey === u || (u.length >= 10 && l.hay.includes(u)))) return 'utr'
  for (const r of c.refs) {
    const k = compact(r)
    if (refUsable(k) && l.hay.includes(k)) return 'reference'
  }
  return null
}

export function brandHit(l: PreparedLine, c: BankCandidate): boolean {
  if (c.brand) {
    const b = compact(c.brand)
    if (l.counterpartyBrand && compact(l.counterpartyBrand) === b) return true
    if (b.length >= 4 && l.hay.includes(b)) return true
  }
  return !l.counterpartyBrand && !!KIND_OF[c.type] && KIND_OF[c.type] === l.counterpartyKind
}

export function methodHit(l: PreparedLine, c: BankCandidate): boolean {
  const m = c.method ? METHOD_CHANNELS[c.method.toLowerCase()] : undefined
  return !!m && m.includes(l.channel)
}

/** Days from the record's date to the line (txn or value date, whichever is nearer); null outside the window. */
export function windowGap(l: Pick<MatchLine, 'txnDate' | 'valueDate'>, c: Pick<BankCandidate, 'date' | 'windowBefore' | 'windowAfter'>): number | null {
  let best: number | null = null
  for (const d of [l.txnDate, l.valueDate]) {
    if (!d) continue
    const gap = daysBetween(c.date, d)
    if (gap < -c.windowBefore || gap > c.windowAfter) continue
    if (best === null || Math.abs(gap) < Math.abs(best)) best = gap
  }
  return best
}

export function partyScore(l: PreparedLine, c: BankCandidate): number {
  if (!c.party) return 0
  return Math.max(nameScore(c.party, l.counterparty), nameScore(c.party, l.description))
}

export function scoreCandidate(l: PreparedLine, c: BankCandidate): ScoredCandidate | null {
  if (c.direction !== l.direction || c.remainingPaise <= 0 || l.open <= 0) return null
  const exact = c.remainingPaise === l.open
  const hit = idHit(l, c)
  if (hit && exact) return { candidate: c, tier: 'sure', confidence: hit === 'utr' ? 100 : 95, reasons: [hit, 'amount'] }
  // The id is there but the amounts differ: the line pays part of the record, or the record is off.
  if (hit) return { candidate: c, tier: 'likely', confidence: 70, reasons: [hit, 'partial_amount'] }
  if (!exact) return null
  const gap = windowGap(l, c)
  if (gap === null) return null

  const name = partyScore(l, c)
  const brand = brandHit(l, c)
  const vpa = !!c.vpa && !!l.counterpartyVpa && c.vpa.toLowerCase() === l.counterpartyVpa.toLowerCase()
  const method = methodHit(l, c)
  const abs = Math.abs(gap)
  const reasons: MatchReason[] = ['amount']
  if (abs === 0) reasons.push('same_day')
  else if (abs <= 3) reasons.push('near_date')
  if (name >= 0.5) reasons.push('name')
  if (brand) reasons.push('brand')
  if (vpa) reasons.push('vpa')
  if (method) reasons.push('method')
  const datePts = abs === 0 ? 12 : abs <= 1 ? 8 : abs <= 3 ? 4 : 0

  if (name >= 0.5 || brand || vpa) {
    const confidence = Math.min(90, 60 + datePts + Math.round(name * 10) + (brand ? 6 : 0) + (vpa ? 10 : 0) + (method ? 3 : 0))
    return { candidate: c, tier: 'likely', confidence, reasons }
  }
  return { candidate: c, tier: 'possible', confidence: Math.min(55, 30 + datePts + (method ? 5 : 0)), reasons }
}

const TIER_RANK = { sure: 3, likely: 2, possible: 1 } as const

/** Best first: tier, then confidence, then the nearer date. */
export function rankScored(list: ScoredCandidate[], line: Pick<MatchLine, 'txnDate'>): ScoredCandidate[] {
  return [...list].sort(
    (a, b) =>
      TIER_RANK[b.tier] - TIER_RANK[a.tier] ||
      b.confidence - a.confidence ||
      Math.abs(daysBetween(a.candidate.date, line.txnDate)) - Math.abs(daysBetween(b.candidate.date, line.txnDate))
  )
}
