import { paramNamesOf, splitFilterValues, toParams, type FilterField, type ParamSource } from '@jeffi/list-filters/client'
import type { FilterSpec } from '@/lib/dashboards/types'
import { isDate, type Period } from '@/lib/overview/period'

// What a list hands its KPI cards (client-safe): its date in use as the period, the filters a catalogue field means
// just as the list does, and by name the others, which a changed card says it doesn't follow.

/** Per list entity: its catalogue cube, whose data alone a list's filter is for. */
const CUBES: Record<string, string> = {
  orders: 'orders',
  packing_slips: 'orders',
  returns: 'returns',
  replacements: 'replacements',
  tasks: 'tasks',
  quotations: 'quotations',
  cash_sale: 'cash_sales',
  reviews: 'reviews',
}

/** Per list entity: filter key to catalogue dim, only where the column and its values are the same. */
const DIMS: Record<string, Record<string, string>> = {
  orders: { status: 'status', payment_status: 'payment_status', source: 'source', payment_mode: 'payment_mode', shipment_status: 'shipment_status', igst: 'interstate' },
  packing_slips: { status: 'status', source: 'source' },
  returns: { status: 'status', reason: 'reason', source: 'source' },
  replacements: { status: 'status', reason: 'reason', source: 'source' },
  tasks: { priority: 'priority', task_status: 'status', type: 'type', auto_created: 'automatic' },
  quotations: { status: 'status', converted: 'converted' },
  cash_sale: { payment_status: 'payment_status', payment_mode: 'payment_mode' },
  reviews: { rating: 'rating', verified: 'verified' },
}

export interface ListCardProps {
  period: Period | null
  filters: FilterSpec[]
  unfiltered: string[]
}

/** `date` is the list's date field read as the period (both ends set); `search` its search param and name on the page. */
export function listCardProps(
  entity: string,
  fields: FilterField[],
  source: ParamSource,
  { date, search }: { date?: FilterField; search?: { param: string; label: string } } = {}
): ListCardProps {
  const params = toParams(source)
  const dims = DIMS[entity] ?? {}
  const out: ListCardProps = { period: null, filters: [], unfiltered: [] }
  for (const f of fields) {
    const names = paramNamesOf(f)
    const [from, to] = names.map(n => params.get(n) ?? '')
    if (!from && !to) continue
    if (f === date && isDate(from) && isDate(to) && from <= to) {
      out.period = { from, to }
      continue
    }
    const dim = names.length === 1 ? dims[f.key ?? names[0]] : undefined
    const values = splitFilterValues(from, { commas: true })
    // A value the field doesn't offer (a virtual choice, an old link) may mean something else.
    const choices = f.options
    const known = !choices || values.every(v => choices.some(o => o.value === v))
    if (dim && values.length && known) out.filters.push({ dim, op: 'is', values, cube: CUBES[entity] })
    else out.unfiltered.push(f.label)
  }
  if (search && params.get(search.param)?.trim()) out.unfiltered.push(search.label)
  return out
}
