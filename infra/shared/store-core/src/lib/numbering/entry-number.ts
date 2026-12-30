import { activeFormat, customNumber, invoiceNumberFrom, readNumberSettings, type EntryFacts, type NumberDb, type NumberKind } from '@jeffi/api-contracts'
import { getStateCode } from '@jeffi/gst'
import { query } from '@/lib/shared/db'
import { getStoreRegion } from '@/lib/region/store-region-server'

// The store's own numbers (Site Controls › Numbers) for what the Next apps create. The counter and the claim go
// through the pool, never the caller's transaction, so they commit at once and checkout never waits on them.
export const numberDb: NumberDb = { query: (text, params) => query(text, params as unknown[]) }

/** The number in the store's own format, or null when it never set one. `state`: the delivery state. */
export async function ownEntryNumber(kind: NumberKind, facts?: EntryFacts, state?: string | null): Promise<string | null> {
  const region = await getStoreRegion()
  const all = state && !facts?.region ? { ...facts, region: regionFact(state, region.isIndia) } : facts
  return customNumber(numberDb, kind, { zone: region, isIndia: region.isIndia, facts: all })
}

/** The store's number for a new entry, or what `legacy` makes when the store never set a format. */
export async function entryNumber(kind: NumberKind, facts: EntryFacts | undefined, legacy: () => string | Promise<string>, state?: string | null): Promise<string> {
  return (await ownEntryNumber(kind, facts, state)) ?? legacy()
}

/** The delivery region as two characters: an Indian state's GST code, elsewhere the first two letters of the state. */
export function regionFact(state: string | null | undefined, isIndia: boolean): string | undefined {
  const s = (state ?? '').trim()
  if (!s) return undefined
  return isIndia ? getStateCode(s) || undefined : s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 2) || undefined
}

/** An invoice number for a sequence the caller took: the store's invoice format, else what the caller always made. */
export async function storeInvoiceNumber(prefix: string, fy: string, seq: number, legacy: () => string): Promise<string> {
  const settings = await readNumberSettings(numberDb).catch(() => null)
  if (!activeFormat(settings, 'invoice')) return legacy()
  const region = await getStoreRegion()
  return invoiceNumberFrom(settings, { prefix, fy, seq, at: new Date(), zone: region })
}
