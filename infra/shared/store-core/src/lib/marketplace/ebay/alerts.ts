import type { Finding } from '@/lib/channels/alerts-engine'
import { refreshState } from './auth'
import type { SellingLimit } from './limits'

// eBay's own alerts beside the marketplace ones: the sign-in that ends after about 18 months, and the selling limit.

const day = (iso: string) => iso.slice(0, 10)

export function ebayFindings(input: {
  fields: Record<string, string>
  limit?: SellingLimit | null
  left?: { quantity: number | null; amount: number | null } | null
  now?: number
}): Finding[] {
  const out: Finding[] = []
  const r = refreshState(input.fields, input.now)
  if (r.expired) {
    out.push({
      rule: 'ebay_sign_in',
      key: 'ebay_sign_in:ended',
      severity: 'critical',
      title: 'The eBay sign-in has ended',
      message: 'Orders, stock and prices no longer reach eBay. Open eBay settings and connect again.',
    })
  } else if (r.remind && r.expiresAt) {
    out.push({
      rule: 'ebay_sign_in',
      // One alert per week left, so it comes back while nobody acts on it.
      key: `ebay_sign_in:ends:${Math.ceil((r.daysLeft ?? 0) / 7)}`,
      severity: 'warning',
      title: `The eBay sign-in ends on ${day(r.expiresAt)}`,
      message: `${r.daysLeft} days left. Open eBay settings and connect again before then; nothing else changes.`,
    })
  }
  const { limit, left } = input
  if (limit && left) {
    const low = (l: number | null, total: number | null) => l != null && total != null && total > 0 && l / total <= 0.1
    if (low(left.quantity, limit.quantity) || low(left.amount, limit.amount)) {
      const parts = [left.quantity != null ? `${left.quantity} items` : null, left.amount != null ? `${left.amount.toFixed(2)} ${limit.currency ?? ''}`.trim() : null].filter(Boolean)
      out.push({
        rule: 'ebay_selling_limit',
        key: `ebay_selling_limit:${left.quantity ?? ''}:${left.amount ?? ''}`,
        severity: left.quantity === 0 || left.amount === 0 ? 'critical' : 'warning',
        title: 'The eBay selling limit is nearly used up',
        message: `${parts.join(' and ')} left this month. eBay refuses new listings beyond it; ask eBay to raise it.`,
      })
    }
  }
  return out
}
