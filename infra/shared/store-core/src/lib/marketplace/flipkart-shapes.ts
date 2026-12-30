import { redactBuyerPii } from './pii'

// Flipkart documents these payloads as field tables with no example, so they are read loosely and the
// first one of each kind is logged for a live run to confirm.

type Obj = Record<string, any>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : [])

const logged = new Set<string>()

/** Handover one-time codes and download keys stay out of the logs. */
const mask = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(mask) : isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, /otc|secret|token/i.test(k) ? '[masked]' : mask(x)])) : v

export function logShapeOnce(kind: string, payload: unknown): void {
  if (logged.has(kind)) return
  logged.add(kind)
  const text = JSON.stringify(mask(redactBuyerPii(payload ?? null))).replace(/x_secret_key=[^&"\s]+/g, 'x_secret_key=[masked]')
  console.info(`[flipkart] unconfirmed ${kind} payload: ${text.slice(0, 2000)}`)
}

/** The rows of a response whose wrapper isn't documented: the array itself, the first array holding such rows, or one record. */
export function rowsIn(res: unknown, isRow: (row: Obj) => boolean): Obj[] {
  if (Array.isArray(res)) return arr(res)
  if (!isObj(res)) return []
  if (isRow(res)) return [res]
  for (const v of Object.values(res)) if (arr(v).some(isRow)) return arr(v)
  return []
}

/** Courier groups with shipments waiting; a row without a count is taken to have some. */
export const handoverGroups = (res: unknown): Obj[] => rowsIn(res, r => !!r.vendorGroupCode).filter(g => g.vendorGroupCode && Number(g.count ?? 1) > 0)

/** Self-ship couriers. The docs name the fields both vendor_name/vendor_code and name/vendorcode. */
export const selfShipVendors = (res: unknown) =>
  rowsIn(res, r => !!(r.vendor_name ?? r.vendorName ?? r.name ?? r.display_name)).map(v => ({
    name: (v.vendor_name ?? v.vendorName ?? v.name ?? v.display_name) as string | undefined,
    code: (v.vendor_code ?? v.vendorCode ?? v.vendorcode) as string | undefined,
    aliases: [v.vendor_name, v.vendorName, v.name, v.display_name, v.displayName, v.vendor_code, v.vendorCode, v.vendorcode],
  }))

const IST_MS = 5.5 * 3600_000
const istShift = (d: Date | string) => new Date(new Date(d).getTime() + IST_MS).toISOString()

/** yyyy-MM-dd in IST: self-ship delivery, pack invoices and return dates ("Date" in the docs). */
export const istDate = (d: Date | string = new Date()) => istShift(d).slice(0, 10)

/** Self-ship dispatch dates are "DateTime" with no format given: read as ISO 8601 in IST. */
export const istDateTime = (d: Date | string = new Date()) => `${istShift(d).slice(0, 19)}+05:30`

/** The docs don't say whether priceComponents are per unit or per line. We read sellingPrice as per
 * unit ("product price listed by the seller"); the first multi-unit line is logged to check that. */
export function logMultiUnitPrice(orderItems: unknown): void {
  const hit = arr(orderItems).find(i => Number(i.quantity) > 1 && i.priceComponents)
  if (hit) logShapeOnce('multi-unit price', { quantity: hit.quantity, priceComponents: hit.priceComponents })
}
