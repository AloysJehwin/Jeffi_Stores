import 'server-only'
import { timingSafeEqual } from 'crypto'
import { NextResponse } from 'next/server'
import { queryOne } from '@/lib/shared/db'
import { resolveTenantFromHost, slugFromHost } from '@/lib/tenant-registry'
import { billingTenantId, runWithTenantContext } from '@/lib/tenancy/tenant-context'
import { inWebhookInbox } from '@/lib/reliability/route-inbox'
import { parseCourierDate } from '@/lib/shipping/courier-edd'
import { resolveRegistryCourierCreds } from '@/lib/integrations/resolve'
import { applyShipmentUpdate } from '@/lib/shipping/providers/apply-update'
import { courierRow } from '@/lib/shipping/providers/registry'
import { mapStatus, parseCourierConfig, pick } from './config'

// Status pushes from a registry courier on the store's own host (/api/webhooks/courier/<slug>). The carrier sends the
// store's webhook_token (its own connection, else the platform env var the registry names) in the header the
// courier's settings name (default x-webhook-token); it is compared in constant time. Status only moves forward.

const MAX_BYTES = 1024 * 1024
const json = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
const same = (a: string, b: string) => {
  const x = Buffer.from(a, 'utf8')
  const y = Buffer.from(b, 'utf8')
  return x.length === y.length && timingSafeEqual(x, y)
}

async function handleForStore(request: Request, raw: string, slug: string): Promise<Response> {
  const row = await courierRow(slug)
  const parsed = row && !row.builtin && row.enabled ? parseCourierConfig(row.config) : null
  if (!row || !parsed?.ok || !parsed.config.webhook) return json({ error: 'Unknown courier' }, 404)
  const config = parsed.config
  const hook = config.webhook!
  const tenantId = await billingTenantId()
  const expected = (await resolveRegistryCourierCreds(slug, row.credentials, tenantId)).values.webhook_token ?? ''
  if (!expected) return json({ error: 'Not connected' }, 404)
  const presented = request.headers.get(hook.tokenHeader ?? 'x-webhook-token')
  if (!presented || !same(presented, expected)) return json({ error: 'Invalid token' }, 401)

  let body: unknown
  try {
    body = JSON.parse(raw)
  } catch {
    return json({ error: 'Invalid JSON' }, 400)
  }
  const awb = String(pick(body, hook.awb) ?? '').trim()
  if (!awb) return json({ ok: true, matched: false })
  const rawStatus = pick(body, hook.status)
  const time = hook.time ? pick(body, hook.time) : null
  const event = { provider: `courier:${slug}`, eventId: `${awb}:${String(rawStatus ?? '')}:${String(time ?? '')}`, eventType: rawStatus == null ? null : String(rawStatus), payload: raw }

  return inWebhookInbox(
    event,
    async failed => {
      try {
        const order = await queryOne<{ id: string }>(`SELECT id FROM orders WHERE shipping_provider = $1 AND awb_number = $2 LIMIT 1`, [slug, awb])
        if (!order) return json({ ok: true, matched: false })
        const shipmentStatus = mapStatus(config, rawStatus)
        if (!shipmentStatus) return json({ ok: true, matched: true, applied: false })
        const edd = hook.edd ? pick(body, hook.edd) : null
        const courierName = hook.courierName ? pick(body, hook.courierName) : null
        const r = await applyShipmentUpdate(order.id, {
          shipmentStatus,
          statusDateTime: time == null ? null : String(time),
          courierEdd: edd == null ? null : parseCourierDate(String(edd)),
          courierName: courierName == null ? null : String(courierName),
        })
        return json({ ok: true, matched: true, applied: true, orderStatus: r.orderStatus })
      } catch (err) {
        console.error(`[webhook:courier:${slug}] failed`, err)
        failed(err)
        return json({ error: 'retry' }, 503)
      }
    },
    { duplicate: () => json({ ok: true, duplicate: true }), inFlight: () => json({ error: 'in flight' }, 409) }
  )
}

export async function handleCourierWebhook(request: Request, slug: string): Promise<Response> {
  if (!/^[a-z][a-z0-9_-]{1,31}$/.test(slug)) return json({ error: 'Unknown courier' }, 404)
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
    return handleForStore(request, raw, slug)
  }
  const store = tenant
  return runWithTenantContext(store, () => handleForStore(request, raw, slug))
}
