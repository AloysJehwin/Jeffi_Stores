import { isDate, istToday } from '@/lib/overview/period'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { receivedOn } from './money-in'

/**
 * What staff say of an order they set to paid: `payment_mode`, the way its money came in (never credit, which is none),
 * and `paid_on`, the day (YYYY-MM-DD in the store; now without one). Finance counts it there (money-in.ts). Null for no
 * such day or one still to come.
 */
export async function paidByHand(said: { payment_mode?: unknown; paid_on?: unknown }): Promise<{ via: string | null; at: Date | null } | null> {
  const way = typeof said.payment_mode === 'string' ? said.payment_mode.trim().slice(0, 50) : ''
  const via = way && way !== 'credit' ? way : null
  if (!said.paid_on) return { via, at: null }
  const day = String(said.paid_on)
  const { timeZone } = await getStoreRegion()
  if (!isDate(day) || day > istToday(new Date(), timeZone)) return null
  return { via, at: receivedOn(day, timeZone) }
}
