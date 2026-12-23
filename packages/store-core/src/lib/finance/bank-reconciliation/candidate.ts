// Builds candidates from source rows; shared by the store and control-plane sources.
import type { BankCandidate, BankLinkTarget } from './types'

export interface SourceFilter {
  from?: string
  to?: string
  q?: string | null
  amountPaise?: number | null
  ids?: string[]
  limit?: number
}

export const IST = `'Asia/Kolkata'`
export const esc = (q: string) => q.replace(/[\\%_]/g, m => `\\${m}`)

export const str = (v: unknown) => (v == null || v === '' ? null : String(v))

export function candidate(type: BankLinkTarget, r: { id: string; date: string }, paise: number, remaining: number, o: Partial<BankCandidate>): BankCandidate {
  return {
    type,
    id: r.id,
    direction: 'credit',
    amountPaise: Math.abs(paise),
    remainingPaise: remaining,
    date: r.date,
    windowBefore: 1,
    windowAfter: 3,
    utr: null,
    refs: [],
    party: null,
    vpa: null,
    brand: null,
    method: null,
    group: null,
    label: r.id,
    orderId: null,
    expenseId: null,
    ...o,
  }
}
