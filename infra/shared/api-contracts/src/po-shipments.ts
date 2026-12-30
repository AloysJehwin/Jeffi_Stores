import { z } from 'zod'

// A purchase order's shipments from its supplier: the rules the supplier's page (document-service), the admin and the
// tracking job share. Errors are keys under documents.shipments.errors.

/** The orders' shipment statuses (store-core lib/shipping/shipment-status.ts), in timeline order; a test keeps them equal. */
export const PO_SHIPMENT_STATUSES = [
  'created', 'picked_up', 'in_transit', 'out_for_delivery', 'delivery_attempted', 'delivered',
  'rto_initiated', 'rto_in_transit', 'rto_out_for_return', 'rto_delivered',
] as const
export type PoShipmentStatus = (typeof PO_SHIPMENT_STATUSES)[number]

export const PO_SHIPMENT_MODES = ['courier', 'transporter', 'own_vehicle'] as const
export type PoShipmentMode = (typeof PO_SHIPMENT_MODES)[number]

export const PO_SHIPMENT_DOC_KINDS = ['invoice', 'lr', 'ewaybill', 'other'] as const
export type PoShipmentDocKind = (typeof PO_SHIPMENT_DOC_KINDS)[number]

/** Purchase order statuses a shipment can be added to or changed in. */
export const PO_SHIPPABLE = ['sent', 'partial'] as const

export const PO_SHIPMENT_LIMITS = {
  carrier: 80, tracking: 64, url: 500, vehicle: 20, driver: 80, phone: 20, note: 500, location: 120,
  parcels: 9999, weightKg: 100_000, docBytes: 5 * 1024 * 1024, docsPerShipment: 10, perOrder: 30,
} as const

export const isPoShipmentStatus = (v: unknown): v is PoShipmentStatus => typeof v === 'string' && (PO_SHIPMENT_STATUSES as readonly string[]).includes(v)

/** Papers the store keeps: PDF and photos, told by their first bytes, never by the name the browser sent. */
export function sniffPoDocument(b: Uint8Array): { type: string; ext: string } | null {
  const at = (i: number, ...bytes: number[]) => bytes.every((x, k) => b[i + k] === x)
  if (at(0, 0x25, 0x50, 0x44, 0x46, 0x2d)) return { type: 'application/pdf', ext: 'pdf' }
  if (at(0, 0xff, 0xd8, 0xff)) return { type: 'image/jpeg', ext: 'jpg' }
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return { type: 'image/png', ext: 'png' }
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return { type: 'image/webp', ext: 'webp' }
  return null
}

/** A paper's content policy: nothing loads from it; photos are also sandboxed, PDFs not (Chrome's viewer won't open a sandboxed PDF). */
export const poPaperPolicy = (type: string | null | undefined) =>
  `default-src 'none'; img-src 'self'; style-src 'unsafe-inline'${String(type ?? '').toLowerCase().startsWith('application/pdf') ? '' : '; sandbox'}`

/** A paper's name as shown: no path, no control characters, at most 120 characters. */
export const cleanFileName = (name: string) =>
  (name.split(/[\\/]/).pop() ?? '').replace(/[\u0000-\u001f\u007f"<>]/g, '').trim().slice(0, 120) || 'file'

const empty = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v)
const text = (max: number) => z.preprocess(empty, z.string().trim().max(max, 'tooLong').nullish())
// A real calendar day: 2026-02-31 is refused, not rolled over or left to the database.
const realDay = (v: string) => { const d = new Date(`${v}T00:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v }
const day = z.preprocess(empty, z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'badDate').refine(realDay, 'badDate').nullish())
// Kept to three decimals: anything above 0 must stay above 0 once rounded.
const thousandths = (v: number) => v === 0 || v >= 0.001
const url = z.preprocess(
  empty,
  z.string().trim().max(PO_SHIPMENT_LIMITS.url, 'tooLong').refine(v => /^https:\/\/[^\s<>"]+$/i.test(v), 'badUrl').nullish()
)

export const poShipmentInput = z
  .object({
    mode: z.enum(PO_SHIPMENT_MODES, { error: 'pickMode' }),
    carrier_name: text(PO_SHIPMENT_LIMITS.carrier),
    tracking_number: text(PO_SHIPMENT_LIMITS.tracking),
    tracking_url: url,
    vehicle_number: z.preprocess(empty, z.string().trim().toUpperCase().max(PO_SHIPMENT_LIMITS.vehicle, 'tooLong').nullish()),
    driver_name: text(PO_SHIPMENT_LIMITS.driver),
    driver_phone: z.preprocess(empty, z.string().trim().regex(/^\+?[0-9 -]{6,20}$/, 'badPhone').nullish()),
    eway_bill_no: z.preprocess(v => (typeof v === 'string' ? empty(v.replace(/\s+/g, '')) : v), z.string().regex(/^\d{12}$/, 'badEwayBill').nullish()),
    dispatched_on: day,
    expected_on: day,
    parcels: z.preprocess(empty, z.coerce.number().int('badNumber').min(1, 'badNumber').max(PO_SHIPMENT_LIMITS.parcels, 'badNumber').nullish()),
    weight_kg: z.preprocess(empty, z.coerce.number().min(0.001, 'badNumber').max(PO_SHIPMENT_LIMITS.weightKg, 'badNumber').nullish()),
    note: text(PO_SHIPMENT_LIMITS.note),
    lines: z.array(z.object({ po_item_id: z.string().uuid(), quantity: z.coerce.number().min(0, 'badNumber').max(1e9, 'badNumber').refine(thousandths, 'badNumber') })).max(500),
  })
  .superRefine((v, ctx) => {
    if (v.mode !== 'own_vehicle' && !v.carrier_name) ctx.addIssue({ code: 'custom', path: ['carrier_name'], message: 'carrierNeeded' })
    if (v.mode === 'own_vehicle' && !v.vehicle_number) ctx.addIssue({ code: 'custom', path: ['vehicle_number'], message: 'vehicleNeeded' })
    if (v.dispatched_on && v.expected_on && v.expected_on < v.dispatched_on) ctx.addIssue({ code: 'custom', path: ['expected_on'], message: 'expectedBeforeDispatch' })
    if (!v.lines.some(l => l.quantity > 0)) ctx.addIssue({ code: 'custom', path: ['lines'], message: 'pickLines' })
  })
export type PoShipmentInput = z.infer<typeof poShipmentInput>

/** The first error of each field, as keys: what a form shows next to the field. */
export function poShipmentErrors(issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const i of issues) {
    const field = String(i.path[0] ?? 'form')
    const known = /^[a-zA-Z]+$/.test(i.message) ? i.message : 'invalid'
    out[field] ??= known
  }
  return out
}

export interface PoLineRef { id: string; quantity: number | string; received?: number | string | null }
export interface PoShippedRef { po_item_id: string; quantity: number | string }

/**
 * How much of each line is still to be sent: ordered, less what was received (with or without a shipment), less what the
 * open shipments carry. Pass only shipments neither received nor called off.
 */
export function poLeftToShip(lines: PoLineRef[], shipped: PoShippedRef[]): Map<string, number> {
  const left = new Map(lines.map(l => [l.id, Number(l.quantity) - (Number(l.received) || 0)]))
  for (const s of shipped) if (left.has(s.po_item_id)) left.set(s.po_item_id, (left.get(s.po_item_id) ?? 0) - Number(s.quantity))
  for (const [k, v] of left) left.set(k, Math.max(0, Math.round(v * 1000) / 1000))
  return left
}

/** The shipment's lines kept (quantity above 0), or the key of what is wrong with them. */
export function checkPoShipmentLines(
  wanted: Array<{ po_item_id: string; quantity: number }>,
  left: Map<string, number>
): { ok: true; lines: Array<{ po_item_id: string; quantity: number }> } | { ok: false; key: string } {
  const lines = wanted.filter(l => l.quantity > 0)
  if (!lines.length) return { ok: false, key: 'pickLines' }
  if (new Set(lines.map(l => l.po_item_id)).size !== lines.length) return { ok: false, key: 'pickLines' }
  for (const l of lines) {
    if (!left.has(l.po_item_id)) return { ok: false, key: 'unknownLine' }
    if (l.quantity > (left.get(l.po_item_id) ?? 0) + 1e-9) return { ok: false, key: 'tooMany' }
  }
  return { ok: true, lines }
}

/** Late: the expected day is past (in the store's calendar) and it has neither arrived nor been called off. */
export function isPoShipmentLate(
  s: { expected_on: string | Date | null; received_at: unknown; cancelled_at: unknown; status?: string | null },
  today: string
): boolean {
  if (!s.expected_on || s.received_at || s.cancelled_at || s.status === 'delivered') return false
  const day = typeof s.expected_on === 'string' ? s.expected_on.slice(0, 10) : s.expected_on.toISOString().slice(0, 10)
  return day < today
}

/** A carrier's tracking link with the number filled in ({number}), or the link as typed. */
export const fillTrackingUrl = (url: string | null | undefined, number: string | null | undefined) =>
  url ? url.replace('{number}', encodeURIComponent(number ?? '')) : null
