import { getStoreRegion } from '@/lib/region/store-region-server'
import { listStoreProgress, mergeStatus } from '@/lib/setup-guide/progress'
import { queryOne } from '@/lib/shared/db'
import { lookupTenantContextById } from '@/lib/tenant-registry/host-resolution'
import { runWithTenantContext } from '@/lib/tenancy/tenant-context'

// What only a shop's own database knows, read as its setup guide reads it (@/lib/setup-guide). A shop that can't be read
// is missing from the answer, so nobody is written to on a guess.

export interface ShopState {
  /** Steps of the setup guide that are the owner's turn: not done, not waiting for us, not skipped. */
  needsProducts: boolean
  needsPayments: boolean
  /** Products, online payments and payouts are all done: nothing under review, rejected or skipped. */
  readyToSell: boolean
  /** Any order at all, one made at the counter too. */
  ordered: boolean
}

const SLOW_MS = 8000
const AT_ONCE = 5
/** The list, a scenario's page and each run ask for the same shops. */
const TTL_MS = 5 * 60_000
const seen = new Map<string, { at: number; state: Promise<ShopState | null> }>()

type Guide = typeof import('@/lib/setup-guide/status')

async function read(id: string, guide: Guide): Promise<ShopState | null> {
  const ctx = await lookupTenantContextById(id)
  if (!ctx) return null
  return runWithTenantContext(ctx, async () => {
    const [region, marked] = await Promise.all([getStoreRegion(), listStoreProgress()])
    const facts = await guide.buildContext(id, region)
    // One by one, not detectAll: that one calls a check that failed "todo".
    const status = async (step: string) => mergeStatus((await guide.RESOLVERS[step](facts)).status, marked.get(step)?.state)
    const [products, online, payout, order] = await Promise.all([
      status('products'),
      // Abroad kyc-bank is how a shop is paid.
      region.isIndia ? status('razorpay') : 'done',
      status('kyc-bank'),
      queryOne<{ found: boolean }>(`SELECT EXISTS (SELECT 1 FROM orders) AS found`),
    ])
    return {
      needsProducts: products === 'todo',
      needsPayments: online === 'todo' || payout === 'todo',
      readyToSell: [products, online, payout].every(s => s === 'done'),
      ordered: !!order?.found,
    }
  })
}

const inTime = <T>(p: Promise<T>) => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error('too slow')), SLOW_MS).unref?.())])

/** The shops that can be read now, by tenant id. */
export async function readShops(ids: string[]): Promise<Map<string, ShopState>> {
  const out = new Map<string, ShopState>()
  const left = [...new Set(ids)]
  if (!left.length) return out
  const guide = await import('@/lib/setup-guide/status')
  const next = async (): Promise<void> => {
    const id = left.shift()
    if (!id) return
    let hit = seen.get(id)
    if (!hit || Date.now() - hit.at > TTL_MS) {
      hit = {
        at: Date.now(),
        state: inTime(read(id, guide)).catch(e => {
          console.error(`[ecom-campaigns] shop ${id}:`, e instanceof Error ? e.message : e)
          return null
        }),
      }
      seen.set(id, hit)
    }
    const state = await hit.state
    if (state) out.set(id, state)
    return next()
  }
  await Promise.all(Array.from({ length: AT_ONCE }, next))
  return out
}
