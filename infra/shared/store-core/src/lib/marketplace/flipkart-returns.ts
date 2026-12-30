import type { ReturnDecision } from './adapter'
import { istDate, logShapeOnce, rowsIn } from './flipkart-shapes'

// POST /sellers/v2/returns/{approve|reject|pickup}: Flipkart takes these for self-ship returns only.
// The docs give field tables with no example; the body is read from them as { returns: [row] }.

type Obj = Record<string, any>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)

/** Approve and reject require it, but no documented response says where it comes from: look anywhere in the return. */
export function serviceFulfilmentId(v: unknown, depth = 0): string | null {
  if (depth > 5 || !v || typeof v !== 'object') return null
  if (isObj(v)) {
    for (const [k, x] of Object.entries(v)) if (/^service_?fulfil+ment_?id$/i.test(k) && x) return String(x)
  }
  for (const x of Object.values(v)) {
    const hit = serviceFulfilmentId(x, depth + 1)
    if (hit) return hit
  }
  return null
}

export function decisionRequest(
  action: ReturnDecision,
  input: { returnId: string; locationId: string; note?: string; serviceId?: string | null; now?: Date }
): { returns: Obj[] } {
  const { returnId, locationId } = input
  const today = istDate(input.now)
  if (action === 'pickup') return { returns: [{ returnId, locationId, pickupDate: today }] }
  const row: Obj = { returnId, locationId, comments: input.note ?? '' }
  if (input.serviceId) row.serviceFulfilmentId = input.serviceId
  // Reject needs the date of the tech visit; today unless Flipkart asks for another.
  if (action === 'reject') row.serviceDate = today
  return { returns: [row] }
}

/** processingStatus SUCCESS or FAILURE per return. */
export function returnResult(res: unknown, returnId: string): { ok: boolean; message?: string; raw: unknown } {
  const rows = rowsIn(res, r => !!(r.processingStatus ?? r.returnId))
  const row = rows.find(r => String(r.returnId) === returnId) ?? rows[0]
  const failed = /^fail/i.test(String(row?.processingStatus ?? row?.status ?? '')) || !!row?.errorCode
  const message = row?.errorMessage ?? row?.message ?? (failed ? row?.errorCode : undefined)
  return { ok: !failed, message: message ? String(message) : undefined, raw: res }
}

interface ReturnApi {
  get: (url: string) => Promise<any>
  post: (url: string, body: unknown) => Promise<any>
  listUrl: string
  actionUrl: string
  locationId: string
}

/** Looks the return up for its location and service id, then approves, rejects or marks it picked up. */
export async function decideReturn(api: ReturnApi, action: ReturnDecision, returnId: string, note?: string) {
  const record = await api.get(`${api.listUrl}?${new URLSearchParams({ source: 'customer_return', returnIds: returnId })}`).catch(() => null)
  if (record) logShapeOnce('return', record)
  const item = rowsIn(record?.returnItems, x => !!x.returnId)[0]
  const body = decisionRequest(action, { returnId, locationId: String(item?.locationId ?? api.locationId), note, serviceId: serviceFulfilmentId(record) })
  const res = await api.post(api.actionUrl, body)
  logShapeOnce(`return ${action}`, res)
  return returnResult(res, returnId)
}
