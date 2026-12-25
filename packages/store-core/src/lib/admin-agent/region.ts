// The store's region as the assistant reads it, and the tools a store outside India is offered.
import { INDIA_REGION, type StoreRegion } from '@jeffi/i18n'
import type { PromptLocale } from '@/lib/ai/prompt-locale'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { zonedTime } from '@/lib/social/recurring-schedule'
import type { KitTool } from './kit'

/** The store's region; India when it cannot be read. Never throws. */
export async function storeRegion(): Promise<StoreRegion> {
  try {
    return (await getStoreRegion()) ?? INDIA_REGION
  } catch {
    return INDIA_REGION
  }
}

/** Controls operations only an Indian store has; the Controls page and route leave them out abroad too. */
export const INDIA_ONLY_OPERATIONS: ReadonlySet<string> = new Set(['set_mrp_ex_gst', 'set_hsn_code', 'set_gst_percentage', 'set_cod_allowed'])

/** The tool as this store's assistant offers it: as written in India; abroad with its `abroad` words, or none when only an Indian store has it. */
export function toolFor<T extends KitTool>(t: T, loc: PromptLocale): T | null {
  if (loc.isIndia || t.abroad === undefined) return t
  return t.abroad ? ({ ...t, ...t.abroad(loc, t) } as T) : null
}

/** The schema with one property's description replaced, for a tool's words abroad. */
export function describeProp(schema: KitTool['inputSchema'], key: string, description: string): KitTool['inputSchema'] {
  return { ...schema, properties: { ...schema.properties, [key]: { ...schema.properties[key], description } } }
}

/** The schema without one property, for a field a store abroad has no use for. */
export function withoutProp(schema: KitTool['inputSchema'], key: string): KitTool['inputSchema'] {
  const properties = { ...schema.properties }
  delete properties[key]
  return { ...schema, properties, ...(schema.required ? { required: schema.required.filter(k => k !== key) } : {}) }
}

const pad2 = (n: number) => String(Math.trunc(Math.abs(n))).padStart(2, '0')

/** A time given without a zone, on the store's clock with its offset written out; a bare date is 9 in the morning. */
export function onStoreClock(at: string, timeZone: string): string {
  // Anything else is returned as given, for the caller's own check to refuse.
  if (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?)?$/.test(at)) return at
  const [day, time = '09:00'] = at.split('T')
  const hm = time.slice(0, 5)
  let instant = NaN
  try {
    instant = zonedTime(day, hm, timeZone).getTime()
  } catch {
    return at
  }
  if (Number.isNaN(instant)) return at
  const [y, m, d] = day.split('-').map(Number)
  const [h, mi] = hm.split(':').map(Number)
  const offset = Math.round((Date.UTC(y, m - 1, d, h, mi) - instant) / 60000)
  return `${day}T${hm}:00${offset < 0 ? '-' : '+'}${pad2(offset / 60)}:${pad2(offset % 60)}`
}
