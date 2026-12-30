// One bank line that settles several records: a courier's COD remittance, a cash deposit. Pure.
//   cod:<courier>:<day>  orders the books already mark remitted on that day → their total must equal the line
//   codd:<courier>       collected, not yet remitted COD orders → a run of delivery days whose total equals the line
//   cash                 cash sales → a run of sale days, up to the deposit day, whose total equals the line
import type { BankCandidate, MatchReason } from './types'
import { daysBetween } from './normalize'
import { brandHit, windowGap, type PreparedLine } from './score'

export interface GroupMatch {
  records: BankCandidate[]
  confidence: number
  reasons: MatchReason[]
}

const RUN_SPAN: Record<string, number> = { codd: 10, cash: 7 }
const runKind = (group: string) => group.split(':')[0]

function sameDayGroups(l: PreparedLine, list: BankCandidate[]): GroupMatch | null {
  const byKey = new Map<string, BankCandidate[]>()
  for (const c of list) if (c.group?.startsWith('cod:')) byKey.set(c.group, [...(byKey.get(c.group) ?? []), c])
  for (const recs of byKey.values()) {
    if (recs.length < 2) continue
    const total = recs.reduce((s, c) => s + c.remainingPaise, 0)
    if (total !== l.open || windowGap(l, recs[0]) === null) continue
    const brand = brandHit(l, recs[0])
    return { records: recs, confidence: brand ? 85 : 78, reasons: ['group', 'amount', ...(brand ? (['brand'] as MatchReason[]) : [])] }
  }
  return null
}

function runGroups(l: PreparedLine, list: BankCandidate[]): GroupMatch | null {
  const byKey = new Map<string, BankCandidate[]>()
  for (const c of list) {
    if (!c.group || !(runKind(c.group) in RUN_SPAN)) continue
    // Only records dated on or before the line, within how late they may land.
    const gap = daysBetween(c.date, l.txnDate)
    if (gap < 0 || gap > c.windowAfter) continue
    byKey.set(c.group, [...(byKey.get(c.group) ?? []), c])
  }
  for (const [key, recs] of byKey) {
    const span = RUN_SPAN[runKind(key)]
    const days = [...new Set(recs.map(c => c.date))].sort().reverse()
    const totals = new Map<string, number>()
    for (const c of recs) totals.set(c.date, (totals.get(c.date) ?? 0) + c.remainingPaise)
    // Latest run first: the deposit most likely carries the most recent days.
    for (let end = 0; end < days.length; end++) {
      let sum = 0
      for (let start = end; start < days.length; start++) {
        if (daysBetween(days[start], days[end]) > span) break
        sum += totals.get(days[start]) ?? 0
        if (sum > l.open) break
        if (sum !== l.open) continue
        const picked = new Set(days.slice(end, start + 1))
        const records = recs.filter(c => picked.has(c.date))
        if (records.length < 2) break
        const brand = brandHit(l, records[0])
        const near = daysBetween(days[end], l.txnDate) <= 3
        return {
          records,
          confidence: 60 + (brand ? 8 : 0) + (near ? 4 : 0),
          reasons: ['group', 'amount', ...(brand ? (['brand'] as MatchReason[]) : [])],
        }
      }
    }
  }
  return null
}

/** The group of records whose unlinked amounts add up exactly to the line's open amount, if any. */
export function findGroup(l: PreparedLine, candidates: BankCandidate[]): GroupMatch | null {
  if (l.open <= 0) return null
  const list = candidates.filter(c => c.direction === l.direction && c.group && c.remainingPaise > 0)
  if (list.length < 2) return null
  return sameDayGroups(l, list) ?? runGroups(l, list)
}
