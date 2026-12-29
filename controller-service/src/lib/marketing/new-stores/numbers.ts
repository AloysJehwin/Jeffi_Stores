import 'server-only'
import type { Period } from '@/lib/overview/period'
import { addCosts, freeDesigns } from './costs'
import { emptyNumbers, type Numbers, type Way } from './model'
import { addReach } from './reach'
import { newOwners, waysOf } from './sign-ups'
import { inPeriod, type StoreFact } from './stores'

/** Sign-ups, live stores and first payments, always counted afresh: a payment that arrives late still lands on its day. */
export async function addOutcomes(n: Numbers, p: Period, stores: StoreFact[], alsoWaysOf: string[] = []): Promise<Map<string, Way>> {
  const owners = await newOwners(p)
  const live = stores.filter(s => inPeriod(s.liveDay, p))
  const paid = stores.filter(s => inPeriod(s.paidDay, p))
  const ways = await waysOf([...owners, ...[...live, ...paid].map(s => s.ownerId), ...alsoWaysOf])
  const wayOfOwner = (id: string | null) => (id && ways.get(id)) || 'own'
  for (const id of owners) n[wayOfOwner(id)].signups++
  for (const s of live) n[wayOfOwner(s.ownerId)].live++
  for (const s of paid) n[wayOfOwner(s.ownerId)].paid++
  return ways
}

/** Everything about these days, counted from the records. */
export async function countDays(p: Period, stores: StoreFact[]): Promise<Numbers> {
  const n = emptyNumbers()
  const designs = await freeDesigns(p)
  const [ways] = await Promise.all([addOutcomes(n, p, stores, designs.map(d => d.owner)), addReach(n, p)])
  await addCosts(n, p, designs, ways)
  return n
}
