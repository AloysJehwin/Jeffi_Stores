import { query, queryMany, queryOne } from '@jeffi/tenancy'
import { zonedToday } from '@jeffi/i18n'
import { NextRequest, NextResponse } from '../../next'
import { getStoreRegion } from '../../lib/store-region'
import { addStatus } from '../../lib/po-shipments'
import { notifyStore } from '../../lib/po-shipment-notify'

// Calls from the store's scheduled job and the tracking feed, with no admin: the late sweep, the shipments that can be
// tracked, a tracker's state, and a status event from the feed. A token carrying an admin or a customer is refused.

type Ctx = { params: Promise<Record<string, string>> }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const refusal = (req: NextRequest) =>
  req.claims?.adminId || req.claims?.userId ? NextResponse.json({ error: 'Forbidden' }, { status: 403 }) : null

type Ref = { id: string; seq: number; po_id: string; po_number: string; supplier_name: string; expected_on: string | null }
const REF = `s.id, s.seq, s.po_id, po.po_number, sp.name AS supplier_name, to_char(s.expected_on, 'YYYY-MM-DD') AS expected_on`
const notice = (r: Ref) => ({ poId: r.po_id, poNumber: r.po_number, supplierName: r.supplier_name, shipmentId: r.id, seq: r.seq, expectedOn: r.expected_on })

/** Shipments past their expected day and not delivered: one timeline entry and one notice each, once. */
export async function late(req: NextRequest) {
  const refused = refusal(req)
  if (refused) return refused
  const today = zonedToday((await getStoreRegion()).timeZone)
  const rows = await queryMany<Ref>(
    `UPDATE po_shipments s SET late_notified_at = NOW()
       FROM purchase_orders po, suppliers sp
      WHERE po.id = s.po_id AND sp.id = po.supplier_id AND po.status IN ('sent', 'partial') AND s.late_notified_at IS NULL AND s.received_at IS NULL
        AND s.cancelled_at IS NULL AND s.expected_on < $1::date AND s.status <> 'delivered'
      RETURNING ${REF}`,
    [today]
  )
  for (const r of rows) {
    await query(`INSERT INTO po_shipment_events (shipment_id, kind, source) VALUES ($1, 'late', 'system')`, [r.id])
    await notifyStore('late', notice(r))
  }
  return NextResponse.json({ late: rows.length })
}

/** Courier shipments with a tracking number and no tracker yet, for the job to register with the store's account. */
export async function trackable(req: NextRequest) {
  const refused = refusal(req)
  if (refused) return refused
  const rows = await queryMany<{ id: string; po_id: string; tracking_number: string; carrier_name: string | null }>(
    `SELECT s.id, s.po_id, s.tracking_number, s.carrier_name FROM po_shipments s JOIN purchase_orders po ON po.id = s.po_id
      WHERE s.tracking_number IS NOT NULL AND s.mode <> 'own_vehicle' AND po.status IN ('sent', 'partial')
        AND (s.tracker_state IS NULL OR (s.tracker_state = 'retry' AND s.updated_at < NOW() - INTERVAL '6 hours'))
        AND s.received_at IS NULL AND s.cancelled_at IS NULL AND s.created_at > NOW() - INTERVAL '60 days'
      ORDER BY s.created_at LIMIT 50`
  )
  return NextResponse.json({ shipments: rows })
}

/** What became of a tracker: registered (with its id), skipped, failed for good, or to retry later (with a short reason). */
export async function tracker(req: NextRequest, ctx: Ctx) {
  const refused = refusal(req)
  if (refused) return refused
  const { sid } = await ctx.params
  if (!UUID.test(sid ?? '')) return NextResponse.json({ error: 'not_found' }, { status: 404 })
  const b = (await req.json().catch(() => null)) as { state?: string; id?: string | null; reason?: string | null } | null
  if (!['registered', 'skipped', 'failed', 'retry'].includes(String(b?.state))) return NextResponse.json({ error: 'bad_state' }, { status: 400 })
  await query(`UPDATE po_shipments SET tracker_state = $2, tracker_id = $3, tracker_reason = $4, updated_at = NOW() WHERE id = $1`, [
    sid, b!.state, b?.id?.slice(0, 120) ?? null, b?.reason?.slice(0, 200) ?? null,
  ])
  return NextResponse.json({ ok: true })
}

/** A status event from the tracking feed (lands once per event id); the store hears of delivery and of trouble. */
export async function feed(req: NextRequest, ctx: Ctx) {
  const refused = refusal(req)
  if (refused) return refused
  const { sid } = await ctx.params
  if (!UUID.test(sid ?? '')) return NextResponse.json({ error: 'not_found' }, { status: 404 })
  const ref = await queryOne<Ref & { tracking_number: string | null }>(
    `SELECT ${REF}, s.tracking_number FROM po_shipments s JOIN purchase_orders po ON po.id = s.po_id JOIN suppliers sp ON sp.id = po.supplier_id WHERE s.id = $1`, [sid]
  )
  if (!ref) return NextResponse.json({ error: 'not_found' }, { status: 404 })
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null
  const str = (k: string) => (typeof b?.[k] === 'string' ? (b[k] as string) : null)
  // Events of a number the shipment no longer carries (corrected since) are left out.
  const norm = (v: string | null) => (v ?? '').replace(/\s+/g, '').toUpperCase()
  if (str('tracking_number') && norm(str('tracking_number')) !== norm(ref.tracking_number)) return NextResponse.json({ written: false, status: null })
  const r = await addStatus(ref.po_id, sid, {
    status: String(b?.status ?? ''), happenedAt: str('happened_at'), location: str('location'), note: str('note'),
    needsAttention: b?.needs_attention === true, externalId: str('external_id'),
  }, { by: 'system' })
  // A called-off shipment still gets the carrier's events: kept nowhere, answered as handled so the feed goes on.
  if (!r.ok && r.errors.form === 'cancelled') return NextResponse.json({ written: false, status: null })
  if (!r.ok) return NextResponse.json({ error: Object.values(r.errors)[0] }, { status: r.status })
  // Trouble (customs, lost, damaged) often keeps the status: a new event that needs a look is told too.
  const trouble = b?.needs_attention === true || r.status.startsWith('rto_')
  if (r.written && (r.status !== r.before || trouble)) {
    if (r.status === 'delivered' && r.before !== 'delivered') await notifyStore('delivered', notice(ref))
    else if (trouble) await notifyStore('attention', notice(ref))
  }
  return NextResponse.json({ written: r.written, status: r.status })
}
