import 'server-only'
import { istToday } from '@/lib/overview/period'
import { numbersFor } from './days'
import { goalState, spanRange, type NewStoresView, type Span } from './model'
import { readSettings, team } from './settings'
import { countStores, loadStores } from './stores'

/** What the page shows. Team members' names only for who may choose them. */
export async function newStoresView(span: Span, canWrite: boolean, now = new Date()): Promise<NewStoresView> {
  const today = istToday(now)
  const [{ goal, mail }, stores] = await Promise.all([readSettings(), loadStores()])
  const range = spanRange(span, today, goal)
  const counted = goal && countStores(stores, goal, today)
  const [numbers, members] = await Promise.all([numbersFor(range, stores), canWrite ? team() : []])
  return {
    span, range, numbers, goal, state: goal && counted && goalState(goal, counted.stores, counted.left, today),
    unseen: stores.filter(s => s.unseen).length, mail, team: members, at: now.toISOString(),
  }
}
