import { activeFormat, customNumber, invoiceNumberFrom, readNumberSettings, type EntryFacts, type NumberDb, type NumberKind } from '@jeffi/api-contracts'
import { queryMany } from '@jeffi/tenancy'
import { getStoreRegion } from './store-region'

// The store's own numbers (Admin › Site Controls › Numbers) for what this service creates. The counter and the
// claim go through the pool, never the caller's transaction, so they commit at once.
export const numberDb: NumberDb = { query: async (text, params) => ({ rows: await queryMany(text, (params ?? []) as any[]) }) }

/** The store's number for a new entry, or what `legacy` makes when the store never set a format. */
export async function entryNumber(kind: NumberKind, facts: EntryFacts | undefined, legacy: () => string | Promise<string>): Promise<string> {
  const region = await getStoreRegion()
  return (await customNumber(numberDb, kind, { zone: region, isIndia: region.isIndia, facts })) ?? legacy()
}

/** An invoice number for a sequence the caller took: the store's invoice format, else what the caller always made.
 * `db`: the caller's transaction, whose connection reads the format. */
export async function storeInvoiceNumber(db: NumberDb, prefix: string, fy: string, seq: number, legacy: () => string, at: Date = new Date()): Promise<string> {
  const settings = await readNumberSettings(db)
  if (!activeFormat(settings, 'invoice')) return legacy()
  const region = await getStoreRegion()
  return invoiceNumberFrom(settings, { prefix, fy, seq, at, zone: region })
}

/** A supplier as a number: its place in the order suppliers were added (never its name). */
export async function supplierSerial(supplierId: string | null | undefined): Promise<number | undefined> {
  if (!supplierId) return undefined
  const rows = await queryMany<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM suppliers s, suppliers me WHERE me.id = $1 AND (s.created_at, s.id) <= (me.created_at, me.id)`,
    [supplierId]
  ).catch(() => [])
  return rows[0]?.n || undefined
}
