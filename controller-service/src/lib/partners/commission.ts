// The partner commission rules as pure functions: what one charge earns, how many months a merchant has left, and
// which accrued commissions a payout settles.

export interface CommissionPartner {
  status: string
  commissionPct: number
  commissionMonths: number
}

/** `from` plus whole calendar months, clamped to the end of a shorter month (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(from: Date, months: number): Date {
  const d = new Date(from.getTime())
  const day = d.getUTCDate()
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() + months)
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()
  d.setUTCDate(Math.min(day, last))
  return d
}

/** The commission a charge earns, or null: partner not active, charge outside the window or with nothing net to pay on. */
export function commissionFor(o: { chargePaise: number; refundedPaise?: number; chargedAt: Date; firstChargeAt: Date; partner: CommissionPartner }): { netPaise: number; commissionPaise: number } | null {
  const { partner } = o
  if (partner.status !== 'active') return null
  const net = Math.max(0, Math.floor(o.chargePaise) - Math.max(0, Math.floor(o.refundedPaise ?? 0)))
  if (net <= 0) return null
  if (o.chargedAt.getTime() < o.firstChargeAt.getTime()) return null
  if (o.chargedAt.getTime() >= addMonths(o.firstChargeAt, partner.commissionMonths).getTime()) return null
  // Integer maths on hundredths of a percent: 10.00% of 49900 is exactly 4990.
  const commissionPaise = Math.floor((net * Math.round(partner.commissionPct * 100)) / 10000)
  return commissionPaise > 0 ? { netPaise: net, commissionPaise } : null
}

/** Whole months of the window still ahead of `now` (a part month counts), 0 once it has ended, null before a first payment. */
export function monthsLeft(firstChargeAt: Date | null, commissionMonths: number, now: Date = new Date()): number | null {
  if (!firstChargeAt) return null
  const end = addMonths(firstChargeAt, commissionMonths)
  if (now.getTime() >= end.getTime()) return 0
  let n = 0
  while (n < commissionMonths && addMonths(now, n).getTime() < end.getTime()) n++
  return Math.min(n, commissionMonths)
}

/** The oldest accrued commissions (given oldest first) that the amount covers in full; none is split. */
export function allocatePayout(accrued: { id: string; commissionPaise: number }[], amountPaise: number): { ids: string[]; coveredPaise: number } {
  const ids: string[] = []
  let covered = 0
  for (const c of accrued) {
    if (covered + c.commissionPaise > amountPaise) break
    ids.push(c.id)
    covered += c.commissionPaise
  }
  return { ids, coveredPaise: covered }
}
