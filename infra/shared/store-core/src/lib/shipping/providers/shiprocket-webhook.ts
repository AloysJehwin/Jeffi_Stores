import 'server-only'
import { timingSafeEqual } from 'crypto'
import { NextResponse } from 'next/server'
import { queryOne } from '@/lib/shared/db'
import { resolveTenantFromHost, slugFromHost } from '@/lib/tenant-registry'
import { runWithTenantContext } from '@/lib/tenancy/tenant-context'
import { inWebhookInbox } from '@/lib/reliability/route-inbox'
import { resolveShiprocketStatus } from '@/lib/shipping/shipment-status'
import { parseCourierDate } from '@/lib/shipping/courier-edd'
import { SHIPROCKET_WEBHOOK_TOKEN_KEY } from '@/lib/shipping/providers/types'
import { applyShipmentUpdate } from '@/lib/shipping/providers/apply-update'

// Shiprocket status pushes on the store's own host (/api/webhooks/shiprocket). Shiprocket sends the token
// configured in its panel as `x-api-key`; it is compared in constant time with site_settings
// shiprocket_webhook_token, or env SHIPROCKET_WEBHOOK_TOKEN. Status only moves forward.

const MAX_BYTES = 1024 * 1024
const json = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
const same = (a: string, b: string) => {
  const x = Buffer.from(a, 'utf8')
  const y = Buffer.from(b, 'utf8')
  return x.length === y.length && timingSafeEqual(x, y)
}

async function expectedToken(): Promise<string> {
  const row = await queryOne<{ value: string }>(`SELECT value FROM site_settings WHERE key = $1`, [SHIPROCKET_WEBHOOK_TOKEN_KEY]).catch(() => null)
  return row?.value?.trim() || process.env.SHIPROCKET_WEBHOOK_TOKEN || ''
}

async function handleForStore(request: Request, raw: string): Promise<Response> {
  const expected = await expectedToken()
  if (!expected) return json({ error: 'Not connected' }, 404)
  const presented = request.headers.get('x-api-key')
  if (!presented || !same(presented, expected)) return json({ error: 'Invalid token' }, 401)

  let body: any
  try {
    body = JSON.parse(raw)
  } catch {
    return json({ error: 'Invalid JSON' }, 400)
  }
  const awb = String(body?.awb ?? '').trim()
  const srOrderId = body?.sr_order_id != null ? String(body.sr_order_id) : ''
  // Shiprocket's panel test ping carries no shipment: accept it.
  if (!awb && !srOrderId) return json({ ok: true, matched: false })

  const statusId = body?.shipment_status_id ?? body?.current_status_id
  const label = String(body?.current_status ?? body?.shipment_status ?? '') || null
  const scans = (Array.isArray(body?.scans) ? body.scans : []).map((s: any) => ({
    activity: s?.activity ?? s?.status ?? null,
    scanType: s?.['sr-status'] != null ? String(s['sr-status']) : null,
    date: s?.date ?? null,
  }))
  const event = { provider: 'shiprocket', eventId: `${awb || srOrderId}:${statusId ?? label}:${body?.current_timestamp ?? ''}`, eventType: label, payload: raw }

  return inWebhookInbox(
    event,
    async failed => {
      try {
        const order = await queryOne<{ id: string }>(
          `SELECT id FROM orders WHERE shipping_provider = 'shiprocket' AND (($1 <> '' AND awb_number = $1) OR ($2 <> '' AND provider_order_id = $2)) LIMIT 1`,
          [awb, srOrderId]
        )
        if (!order) return json({ ok: true, matched: false })
        const shipmentStatus = resolveShiprocketStatus(statusId, label, scans)
        if (!shipmentStatus) return json({ ok: true, matched: true, applied: false })
        const r = await applyShipmentUpdate(order.id, {
          shipmentStatus,
          statusDateTime: body?.current_timestamp ?? null,
          courierEdd: parseCourierDate(body?.etd),
          courierName: body?.courier_name ?? null,
        })
        return json({ ok: true, matched: true, applied: true, orderStatus: r.orderStatus })
      } catch (err) {
        console.error('[webhook:shiprocket] failed', err)
        failed(err)
        return json({ error: 'retry' }, 503)
      }
    },
    { duplicate: () => json({ ok: true, duplicate: true }), inFlight: () => json({ error: 'in flight' }, 409) }
  )
}

export async function handleShiprocketWebhook(request: Request): Promise<Response> {
  const declared = Number(request.headers.get('content-length') ?? 0)
  if (declared > MAX_BYTES) return json({ error: 'Payload too large' }, 413)
  const raw = await request.text()
  if (raw.length > MAX_BYTES) return json({ error: 'Payload too large' }, 413)

  const host = request.headers.get('host') || new URL(request.url).host
  let tenant
  try {
    tenant = await resolveTenantFromHost(host)
  } catch {
    return json({ error: 'retry' }, 503)
  }
  if (!tenant) {
    // A tenant-shaped host that resolves to nothing must not fall through to the flagship.
    const parsed = slugFromHost(host)
    if (parsed.slug || parsed.isCustomDomain) return json({ error: 'Unknown store' }, 404)
    return handleForStore(request, raw)
  }
  const store = tenant
  return runWithTenantContext(store, () => handleForStore(request, raw))
}
