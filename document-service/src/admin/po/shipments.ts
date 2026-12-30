import { queryMany, queryOne } from '@jeffi/tenancy'
import { PO_SHIPMENT_LIMITS, poLeftToShip } from '@jeffi/api-contracts'
import { zonedToday } from '@jeffi/i18n'
import { NextRequest, NextResponse } from '../../next'
import { authenticateAdmin } from '../../auth'
import { hasScope } from '../../lib/scopes'
import { getStoreRegion } from '../../lib/store-region'
import {
  PURCHASE_LINES, addDocument, addStatus, cancelShipment, documentHeaders, loadShipments, readDocument, readShipmentInput, saveShipment,
} from '../../lib/po-shipments'

// Staff's side of a purchase order's shipments: the same rules as the supplier's page, plus status updates, papers
// sent as base64, and the list of what is on the way per supplier. Reads need inventory:read, changes inventory:write.

type Ctx = { params: Promise<Record<string, string>> }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function staff(request: NextRequest, scope: 'inventory:read' | 'inventory:write') {
  const admin = await authenticateAdmin(request)
  if (!admin) return { res: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  if (!hasScope(admin.role, admin.scopes, scope)) return { res: NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }) }
  return { admin }
}

const bad = (status: number, errors: Record<string, string>) => NextResponse.json({ error: Object.values(errors)[0], errors }, { status })
const ids = async (ctx: Ctx) => {
  const p = await ctx.params
  return UUID.test(p.id ?? '') && (p.sid == null || UUID.test(p.sid)) && (p.did == null || UUID.test(p.did)) ? p : null
}

/** An order's shipments, with each line's ordered and left quantity in its purchase unit. */
export async function GET(request: NextRequest, ctx: Ctx) {
  const a = await staff(request, 'inventory:read')
  if (a.res) return a.res
  const p = await ids(ctx)
  if (!p) return bad(404, { form: 'notFound' })
  const po = await queryOne<{ id: string; status: string }>(`SELECT id, status FROM purchase_orders WHERE id = $1`, [p.id])
  if (!po) return bad(404, { form: 'notFound' })
  const shipments = await loadShipments(p.id)
  const ordered = await queryMany<{ id: string; quantity: string; received: string }>(PURCHASE_LINES, [p.id])
  const left = poLeftToShip(ordered, shipments.filter(s => !s.cancelled_at && !s.received_at).flatMap(s => s.items))
  const today = zonedToday((await getStoreRegion()).timeZone)
  return NextResponse.json({
    status: po.status,
    today,
    shipments,
    lines: ordered.map(o => ({ po_item_id: o.id, ordered: Number(o.quantity), left: left.get(o.id) ?? 0 })),
  })
}

/** Staff enter a shipment the supplier told them about. */
export async function POST(request: NextRequest, ctx: Ctx) {
  const a = await staff(request, 'inventory:write')
  if (a.res) return a.res
  const p = await ids(ctx)
  if (!p) return bad(404, { form: 'notFound' })
  const parsed = readShipmentInput(await request.json().catch(() => null))
  if (!parsed.ok) return bad(400, parsed.errors)
  const r = await saveShipment(p.id, parsed.input, { by: 'staff', adminId: a.admin.adminId })
  return r.ok ? NextResponse.json({ id: r.id }, { status: 201 }) : bad(r.status, r.errors)
}

/** A correction, until the shipment is received. */
export async function PATCH(request: NextRequest, ctx: Ctx) {
  const a = await staff(request, 'inventory:write')
  if (a.res) return a.res
  const p = await ids(ctx)
  if (!p) return bad(404, { form: 'notFound' })
  const parsed = readShipmentInput(await request.json().catch(() => null))
  if (!parsed.ok) return bad(400, parsed.errors)
  const r = await saveShipment(p.id, parsed.input, { by: 'staff', adminId: a.admin.adminId }, p.sid)
  return r.ok ? NextResponse.json({ id: r.id, changed: r.changed }) : bad(r.status, r.errors)
}

export async function cancel(request: NextRequest, ctx: Ctx) {
  const a = await staff(request, 'inventory:write')
  if (a.res) return a.res
  const p = await ids(ctx)
  if (!p) return bad(404, { form: 'notFound' })
  const r = await cancelShipment(p.id, p.sid, { by: 'staff', adminId: a.admin.adminId })
  return r.ok ? NextResponse.json({ ok: true }) : bad(r.status, r.errors)
}

/** A status typed by staff (what the courier's own site says, or a phone call). */
export async function status(request: NextRequest, ctx: Ctx) {
  const a = await staff(request, 'inventory:write')
  if (a.res) return a.res
  const p = await ids(ctx)
  if (!p) return bad(404, { form: 'notFound' })
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const r = await addStatus(p.id, p.sid, {
    status: String(b?.status ?? ''),
    happenedAt: typeof b?.happened_at === 'string' ? b.happened_at : null,
    location: typeof b?.location === 'string' ? b.location : null,
    note: typeof b?.note === 'string' ? b.note : null,
    needsAttention: b?.needs_attention === true,
  }, { by: 'staff', adminId: a.admin.adminId })
  return r.ok ? NextResponse.json({ status: r.status }) : bad(r.status, r.errors)
}

/** One paper as base64 ({ kind, name, data }); type and size are checked on the bytes. */
export async function upload(request: NextRequest, ctx: Ctx) {
  const a = await staff(request, 'inventory:write')
  if (a.res) return a.res
  const p = await ids(ctx)
  if (!p) return bad(404, { form: 'notFound' })
  const b = (await request.json().catch(() => null)) as { kind?: unknown; name?: unknown; data?: unknown } | null
  const data = typeof b?.data === 'string' ? b.data.replace(/^data:[^,]*,/, '') : ''
  if (!data || data.length > Math.ceil((PO_SHIPMENT_LIMITS.docBytes * 4) / 3) + 8) return bad(data ? 413 : 400, { documents: data ? 'fileTooBig' : 'emptyFile' })
  const bytes = new Uint8Array(Buffer.from(data, 'base64'))
  const r = await addDocument(p.id, p.sid, { kind: String(b?.kind ?? 'other'), name: String(b?.name ?? 'paper'), bytes }, 'staff')
  return r.ok ? NextResponse.json({ id: r.id }, { status: 201 }) : bad(r.status, r.errors)
}

export async function paper(request: NextRequest, ctx: Ctx) {
  const a = await staff(request, 'inventory:read')
  if (a.res) return a.res
  const p = await ids(ctx)
  const d = p && (await readDocument(p.id, p.sid, p.did))
  if (!d) return bad(404, { form: 'notFound' })
  return new NextResponse(new Uint8Array(d.body), { headers: documentHeaders(d) })
}

/** What is on the way, oldest expected first, with a count per supplier; ?supplier_id= narrows to one. */
export async function open(request: NextRequest) {
  const a = await staff(request, 'inventory:read')
  if (a.res) return a.res
  const supplier = new URL(request.url).searchParams.get('supplier_id')
  if (supplier && !UUID.test(supplier)) return bad(400, { form: 'invalid' })
  const today = zonedToday((await getStoreRegion()).timeZone)
  // On the way: neither received nor called off, on an order still open.
  const OPEN = `FROM po_shipments s JOIN purchase_orders po ON po.id = s.po_id JOIN suppliers sp ON sp.id = po.supplier_id
      WHERE s.received_at IS NULL AND s.cancelled_at IS NULL AND po.status IN ('sent', 'partial') AND ($2::uuid IS NULL OR po.supplier_id = $2::uuid)`
  const LATE = `(s.expected_on IS NOT NULL AND s.expected_on < $1::date AND s.status <> 'delivered')`
  const rows = await queryMany<Record<string, any>>(
    `SELECT s.id, s.seq, s.po_id, po.po_number, po.supplier_id, sp.name AS supplier_name, s.mode, s.carrier_name, s.tracking_number,
            s.tracking_url, s.status, s.needs_attention, to_char(s.dispatched_on, 'YYYY-MM-DD') AS dispatched_on,
            to_char(s.expected_on, 'YYYY-MM-DD') AS expected_on, ${LATE} AS late
       ${OPEN}
      ORDER BY s.expected_on NULLS LAST, s.created_at LIMIT 200`,
    [today, supplier]
  )
  // The counts cover every shipment, not only the rows listed.
  const suppliers = await queryMany<{ supplier_id: string; supplier_name: string; on_the_way: number; late: number }>(
    `SELECT po.supplier_id, MIN(sp.name) AS supplier_name, COUNT(*)::int AS on_the_way, COUNT(*) FILTER (WHERE ${LATE})::int AS late
       ${OPEN}
      GROUP BY po.supplier_id ORDER BY MIN(sp.name)`,
    [today, supplier]
  )
  return NextResponse.json({ today, shipments: rows, suppliers })
}
