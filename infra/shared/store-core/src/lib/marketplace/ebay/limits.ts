import { EBAY_DAILY_CALLS } from './config'
import { EbayError, type EbayClient } from './client'

// The account's monthly selling limit and what is left of it, the seller's country, and the store's own
// count of calls per eBay API and day so a store never runs past eBay's daily allowance.

export interface SellingLimit {
  quantity: number | null
  amount: number | null
  currency: string | null
}

export async function sellingLimit(client: EbayClient): Promise<SellingLimit | null> {
  const r = await client.json({ api: 'account', path: '/sell/account/v1/privilege' })
  const l = r?.sellingLimit
  if (!l) return null
  return { quantity: Number.isFinite(Number(l.quantity)) ? Number(l.quantity) : null, amount: l.amount ? Number(l.amount.value) : null, currency: l.amount?.currency ?? null }
}

/** What is left this month, from what the store has listed (quantity and value in the limit's currency). */
export function limitLeft(limit: SellingLimit, used: { quantity: number; amount: number }): { quantity: number | null; amount: number | null; reached: boolean } {
  const quantity = limit.quantity == null ? null : Math.max(0, limit.quantity - used.quantity)
  const amount = limit.amount == null ? null : Math.max(0, Math.round((limit.amount - used.amount) * 100) / 100)
  return { quantity, amount, reached: quantity === 0 || amount === 0 }
}

export interface SellerIdentity {
  userId: string | null
  username: string | null
  country: string | null
  site: string | null
}

export async function sellerIdentity(client: EbayClient): Promise<SellerIdentity> {
  const r = await client.json({ api: 'identity', path: '/commerce/identity/v1/user/' })
  const country = r?.businessAccount?.address?.country ?? r?.individualAccount?.registrationAddress?.country ?? null
  return { userId: r?.userId ?? null, username: r?.username ?? null, country, site: r?.registrationMarketplaceId ?? null }
}

const used = new Map<string, number>()
const day = (now: number) => new Date(now).toISOString().slice(0, 10)

/** Counts one call; refuses once the day's allowance for this store and API is spent. */
export function countCall(storeKey: string, api: string, now = Date.now()): void {
  // GraphQL allowances are per operation: 5,000 each unless eBay names a smaller one.
  const limit = EBAY_DAILY_CALLS[api] ?? (api.startsWith('graphql:') ? EBAY_DAILY_CALLS.graphql : undefined)
  if (!limit) return
  const key = `${storeKey}:${api}:${day(now)}`
  const n = (used.get(key) ?? 0) + 1
  if (n > limit) throw new EbayError(`eBay allows ${limit} calls a day for this part of its service and today's are used up. It goes on tomorrow.`, 429)
  used.set(key, n)
  if (used.size > 5000) for (const k of used.keys()) if (!k.endsWith(day(now))) used.delete(k)
}

export const callsToday = (storeKey: string, api: string, now = Date.now()) => used.get(`${storeKey}:${api}:${day(now)}`) ?? 0
export const resetCallCounts = () => used.clear()
