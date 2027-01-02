import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import type { AdminJWTPayload } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { actorOf, channelError, readJson, withPlan } from '@/lib/channels/route'
import { runChange } from '@/lib/channels/change-log'
import { resolveMarketplaceCreds } from '@/lib/integrations/resolve'
import { queryOne, queryMany } from '@/lib/shared/db'
import { RETURN_DECISIONS, type DocumentKind } from './adapter'
import { QUEUE_BUCKETS, channelBucketCounts, listReturns, marketplaceOrderDetail, marketplaceOverview, queueOrders, bucketCounts, type QueueBucket } from './console'
import { DOCUMENT_KINDS, DocumentUnavailableError, marketplaceDocument } from './documents'
import { resolveEndpoints } from './endpoints'
import { createMarketplaceManifest, loadManifestCandidates, manifestProblems } from './manifest'
import { ACTION_VERB, QUEUE_ACTIONS, actionProblem, loadActionTargets, runOrderAction, type ActionTarget } from './order-actions'
import { orderChannelMode, orderChannelModes, resolveOrderAdapter } from './order-adapter'
import { RETURN_ACTIONS, applyReturnAction, loadReturn, returnActionProblem, returnDecisions } from './returns'
import { sendMockTestOrder } from './registry'
import { pushStockAfterOrderEvent } from './stock'
import { CHANNEL_LABEL, ORDER_CHANNELS, isMarketplaceChannel, isOrderChannel, type Logistics, type OrderChannel } from './types'
import { contentDisposition } from '@jeffi/api-contracts'

// Shared handlers behind /api/admin/{amazon,flipkart,myntra,ajio}/{console,orders/action,orders/[id]/document,
// manifest,returns/action} and the cross-channel /api/admin/orders/marketplace/* and
// /api/admin/orders/[id]/marketplace/* routes. The route files do the read scope and plan gate; writes on the
// cross-channel routes are gated here per channel (${channel}_orders:write plus the plan).

const uuid = z.string().uuid()
const notConnected = (channel: OrderChannel) => NextResponse.json({ error: `Connect ${CHANNEL_LABEL[channel]} first.` }, { status: 409 })
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status })

async function adapterFor(channel: OrderChannel) {
  const adapter = await resolveOrderAdapter(channel)
  return adapter ? { adapter } : null
}

/** Null when `admin` may change this channel's orders, else the refusal response. */
export async function channelWriteGate(admin: AdminJWTPayload, channel: OrderChannel): Promise<NextResponse | null> {
  const scope = `${channel}_orders:write`
  if (!hasScope(admin.role, admin.scopes, scope)) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  const gated = await withPlan(admin, scope, `${CHANNEL_LABEL[channel]} orders`)
  return gated instanceof NextResponse ? gated : null
}

const sumCounts = (c: Awaited<ReturnType<typeof channelBucketCounts>>) => {
  const out = Object.fromEntries(QUEUE_BUCKETS.map(b => [b, 0])) as Record<QueueBucket, number>
  for (const per of Object.values(c)) for (const b of QUEUE_BUCKETS) out[b] += per?.[b] ?? 0
  return out
}

/** GET ?view=overview (default) | orders&bucket=new|to_pack|rtd|shipped|closed&q= | returns&scope=open|all.
 * `'all'` serves the orders view across channels. The orders view also carries channelCounts and each channel's mode. */
export async function consoleGet(request: NextRequest, channel: OrderChannel | 'all'): Promise<NextResponse> {
  const sp = request.nextUrl.searchParams
  const view = sp.get('view') ?? (channel === 'all' ? 'orders' : 'overview')
  try {
    if (view === 'orders') {
      const raw = sp.get('bucket') ?? 'new'
      if (!(QUEUE_BUCKETS as readonly string[]).includes(raw)) return bad('Unknown bucket')
      const bucket = raw as QueueBucket
      const modes = await orderChannelModes()
      const [orders, channelCounts] = await Promise.all([queueOrders(channel, bucket, sp.get('q')?.slice(0, 100), 300, modes), channelBucketCounts()])
      const counts = channel === 'all' ? sumCounts(channelCounts) : await bucketCounts(channel)
      return NextResponse.json({ bucket, counts, orders, channelCounts, modes })
    }
    if (channel === 'all') return bad('Pick a channel for this view')
    if (view === 'returns') return NextResponse.json({ returns: await listReturns(channel, sp.get('scope') === 'all' ? 'all' : 'open') })
    if (view !== 'overview') return bad('Unknown view')
    return NextResponse.json(await marketplaceOverview(channel))
  } catch (e) {
    return channelError(e)
  }
}

/** The cross-channel console: ?channel=all|<channel> picks the filter. */
export async function crossConsoleGet(request: NextRequest): Promise<NextResponse> {
  const ch = request.nextUrl.searchParams.get('channel') ?? 'all'
  if (ch !== 'all' && !isOrderChannel(ch)) return bad('Unknown channel')
  return consoleGet(request, ch)
}

const PacketSchema = z
  .object({
    weightGrams: z.number().positive().max(100_000),
    lengthCm: z.number().positive().max(500),
    breadthCm: z.number().positive().max(500),
    heightCm: z.number().positive().max(500),
  })
  .optional()

const TrackingSchema = z
  .object({
    courier: z.string().trim().min(1).max(100),
    trackingNumber: z.string().trim().min(1).max(100),
    trackingUrl: z.string().trim().max(500).optional(),
    shipDate: z.string().trim().max(40).optional(),
  })
  .optional()

const ActionFields = {
  action: z.enum(QUEUE_ACTIONS),
  reason: z.string().trim().max(500).optional(),
  packet: PacketSchema,
  tracking: TrackingSchema,
  pickupSlotId: z.string().trim().max(200).optional(),
  manual: z.boolean().optional(),
}
const ActionBody = z.object({ ids: z.array(uuid).min(1).max(100), ...ActionFields })
const SingleActionBody = z.object(ActionFields)

interface ActionRowResult {
  id: string
  ok: boolean
  error?: string
  status?: string
  message?: string
  packetId?: string | null
  trackingNumber?: string | null
}

type Conn = NonNullable<Awaited<ReturnType<typeof adapterFor>>>

/** One row through validation, the marketplace call and the change log; never throws. */
async function runRow(conn: Conn, t: ActionTarget, body: z.infer<typeof SingleActionBody>, admin: AdminJWTPayload): Promise<ActionRowResult> {
  const { action, reason } = body
  try {
    const outcome = await runChange(
      {
        channel: t.channel,
        action: `order.${action}`,
        entityType: 'order',
        entityId: t.external_order_id,
        summary: `${ACTION_VERB[action]} ${CHANNEL_LABEL[t.channel]} order ${t.external_order_id}${action === 'reject' ? `: ${reason}` : ''}${body.manual ? ' (recorded, done on the portal)' : ''}`,
        before: { status: t.status },
        after: { action, ...(reason ? { reason } : {}), ...(body.manual ? { manual: true } : {}) },
        validate: () => {
          const p = actionProblem(t, action, reason, body)
          return p ? [p] : []
        },
        apply: () => runOrderAction(conn.adapter, t, body),
      },
      actorOf(admin),
      false
    )
    return outcome.ok
      ? { id: t.id, ok: true, status: outcome.result?.status, message: outcome.result?.message, packetId: outcome.result?.shipment?.packetId ?? null, trackingNumber: outcome.result?.shipment?.trackingNumber ?? null }
      : { id: t.id, ok: false, error: outcome.problems.join(' ') || 'Failed' }
  } catch (e) {
    return { id: t.id, ok: false, error: e instanceof Error ? e.message.slice(0, 500) : 'Failed' }
  }
}

/** POST { action, ids, reason?, packet?, tracking?, pickupSlotId?, manual? }: one action over many rows.
 * `channel` null = rows of any channel (each row's channel scope is checked); a row that lacks an input its
 * action needs comes back as that row's error. */
export async function ordersActionPost(request: NextRequest, channel: OrderChannel | null, admin: AdminJWTPayload): Promise<NextResponse> {
  const parsed = ActionBody.safeParse(await readJson(request))
  if (!parsed.success) return bad(parsed.error.issues[0]?.message ?? 'Invalid request')
  const { ids: rawIds, ...body } = parsed.data
  if (body.action === 'reject' && (body.reason ?? '').length < 3) return bad('Give a reason for rejecting.')
  const ids = [...new Set(rawIds)]
  try {
    const targets = new Map((await loadActionTargets(channel, ids)).map(t => [t.id, t]))
    const conns = new Map<OrderChannel, Conn | NextResponse | null>()
    const connFor = async (ch: OrderChannel) => {
      if (!conns.has(ch)) {
        const refused = channel ? null : await channelWriteGate(admin, ch)
        conns.set(ch, refused ?? (await adapterFor(ch)))
      }
      return conns.get(ch)!
    }
    const results: ActionRowResult[] = []
    for (const id of ids) {
      const t = targets.get(id)
      if (!t) {
        results.push({ id, ok: false, error: 'Order not found' })
        continue
      }
      const conn = await connFor(t.channel)
      if (conn instanceof NextResponse) {
        results.push({ id, ok: false, error: (await conn.json().catch(() => null))?.error ?? 'Not allowed' })
        continue
      }
      if (!conn) {
        results.push({ id, ok: false, error: `Connect ${CHANNEL_LABEL[t.channel]} first.` })
        continue
      }
      results.push(await runRow(conn, t, body, admin))
    }
    const done = results.filter(r => r.ok).length
    // The per-channel console treats "nothing changed" as an error; the cross-channel queue reads each row.
    if (!done && channel) return NextResponse.json({ ok: false, error: results[0]?.error ?? 'Nothing changed', results }, { status: 400 })
    return NextResponse.json({ ok: done > 0, done, failed: results.length - done, results })
  } catch (e) {
    return channelError(e, 'Connect the marketplace first.')
  }
}

/** The marketplace order (and channel) behind our orders.id; null when it is not a marketplace order. */
async function byOrderId(orderId: string) {
  if (!uuid.safeParse(orderId).success) return null
  return queryOne<{ id: string; channel: OrderChannel; external_order_id: string }>(`SELECT id, channel, external_order_id FROM marketplace_orders WHERE order_id = $1 ORDER BY created_at LIMIT 1`, [orderId])
}

/** GET /api/admin/orders/[id]/marketplace */
export async function orderMarketplaceGet(orderId: string): Promise<NextResponse> {
  try {
    const mo = await byOrderId(orderId)
    if (!mo) return bad('Not a marketplace order', 404)
    const detail = await marketplaceOrderDetail(orderId, (await orderChannelMode(mo.channel)) ?? 'live')
    return detail ? NextResponse.json(detail) : bad('Not a marketplace order', 404)
  } catch (e) {
    return channelError(e)
  }
}

/** POST /api/admin/orders/[id]/marketplace/action: ActionRequest in, ActionResponse out. */
export async function orderMarketplaceActionPost(request: NextRequest, orderId: string, admin: AdminJWTPayload): Promise<NextResponse> {
  const parsed = SingleActionBody.safeParse(await readJson(request))
  if (!parsed.success) return bad(parsed.error.issues[0]?.message ?? 'Invalid request')
  try {
    const mo = await byOrderId(orderId)
    if (!mo) return bad('Not a marketplace order', 404)
    const refused = await channelWriteGate(admin, mo.channel)
    if (refused) return refused
    const conn = await adapterFor(mo.channel)
    if (!conn) return notConnected(mo.channel)
    const [t] = await loadActionTargets(mo.channel, [mo.id])
    if (!t) return bad('Not a marketplace order', 404)
    const r = await runRow(conn, t, parsed.data, admin)
    if (!r.ok) return bad(r.error ?? 'Failed', 400)
    const detail = await marketplaceOrderDetail(orderId, conn.adapter.mode)
    return NextResponse.json({ ok: true, status: r.status, message: r.message, shipment: detail?.shipment ?? null })
  } catch (e) {
    return channelError(e)
  }
}

/** GET /api/admin/orders/[id]/marketplace/pickup-slots[?weightGrams&lengthCm&breadthCm&heightCm]: Easy Ship windows; [] elsewhere. */
export async function pickupSlotsGet(request: NextRequest, orderId: string): Promise<NextResponse> {
  try {
    const mo = await byOrderId(orderId)
    if (!mo) return bad('Not a marketplace order', 404)
    const conn = await adapterFor(mo.channel)
    if (!conn) return notConnected(mo.channel)
    if (!conn.adapter.pickupSlots) return NextResponse.json({ slots: [] })
    const sp = request.nextUrl.searchParams
    const num = (k: string) => {
      const v = Number(sp.get(k))
      return Number.isFinite(v) && v > 0 ? v : undefined
    }
    const slots = await conn.adapter.pickupSlots(mo.external_order_id, { weightGrams: num('weightGrams'), lengthCm: num('lengthCm'), breadthCm: num('breadthCm'), heightCm: num('heightCm') })
    return NextResponse.json({ slots })
  } catch (e) {
    return channelError(e)
  }
}

/** GET /api/admin/orders/[id]/marketplace/document?kind= (our orders.id). */
export async function orderMarketplaceDocumentGet(request: NextRequest, orderId: string): Promise<Response> {
  const mo = await byOrderId(orderId).catch(() => null)
  if (!mo) return bad('Not a marketplace order', 404)
  return orderDocumentGet(request, mo.channel, mo.id)
}

/** GET /api/admin/orders/marketplace/orders/[mid]/document?kind= (marketplace_orders.id, any channel). */
export async function queueDocumentGet(request: NextRequest, mid: string): Promise<Response> {
  if (!uuid.safeParse(mid).success) return bad('Order not found', 404)
  const row = await queryOne<{ channel: OrderChannel }>(`SELECT channel FROM marketplace_orders WHERE id = $1`, [mid]).catch(() => null)
  if (!row) return bad('Order not found', 404)
  return orderDocumentGet(request, row.channel, mid)
}

/** GET ?kind=label|invoice|manifest[&inline=1]: the PDF, from the store's bucket once fetched. */
export async function orderDocumentGet(request: NextRequest, channel: OrderChannel, id: string): Promise<Response> {
  const kind = request.nextUrl.searchParams.get('kind') as DocumentKind | null
  if (!kind || !DOCUMENT_KINDS.includes(kind)) return bad('kind must be label, invoice or manifest')
  if (!uuid.safeParse(id).success) return bad('Order not found', 404)
  try {
    const conn = await adapterFor(channel)
    if (!conn) return notConnected(channel)
    const doc = await marketplaceDocument(channel, id, kind, conn.adapter)
    if (!doc) return bad('Order not found', 404)
    const inline = request.nextUrl.searchParams.get('inline') === '1'
    return new Response(new Uint8Array(doc.body), {
      headers: {
        'Content-Type': doc.contentType || 'application/pdf',
        'Content-Disposition': contentDisposition(doc.filename, inline),
        'Cache-Control': 'private, no-store',
      },
    })
  } catch (e) {
    if (e instanceof DocumentUnavailableError) return bad(e.message, 409)
    return channelError(e)
  }
}

const ManifestBody = z.object({ ids: z.array(uuid).min(1).max(1000), channel: z.string().optional() })

async function manifestRun(channel: OrderChannel, ids: string[], admin: AdminJWTPayload): Promise<NextResponse> {
  try {
    const conn = await adapterFor(channel)
    if (!conn) return notConnected(channel)
    if (!conn.adapter.createManifest) return bad(`${CHANNEL_LABEL[channel]} manifests are created on its portal.`, 409)
    const creds = isMarketplaceChannel(channel) ? await resolveMarketplaceCreds(channel) : null
    const max = isMarketplaceChannel(channel) ? resolveEndpoints(channel, creds).batch.manifest : 0
    const rows = ids.length > max ? [] : await loadManifestCandidates(channel, ids)
    const outcome = await runChange(
      {
        channel,
        action: 'manifest.create',
        entityType: 'manifest',
        summary: `Created a ${CHANNEL_LABEL[channel]} manifest for ${ids.length} packet${ids.length === 1 ? '' : 's'}`,
        after: { orders: rows.map(r => r.external_order_id) },
        validate: () => manifestProblems(ids, rows, max),
        apply: () => createMarketplaceManifest(channel, conn.adapter, rows),
      },
      actorOf(admin),
      false
    )
    if (!outcome.ok) return NextResponse.json({ error: outcome.problems.join(' '), problems: outcome.problems }, { status: 400 })
    return NextResponse.json({ ok: true, ...outcome.result })
  } catch (e) {
    return channelError(e)
  }
}

/** POST { ids }: one manifest for the picked ready-to-dispatch orders' packets. */
export async function manifestPost(request: NextRequest, channel: OrderChannel, admin: AdminJWTPayload): Promise<NextResponse> {
  const parsed = ManifestBody.safeParse(await readJson(request))
  if (!parsed.success) return bad(parsed.error.issues[0]?.message ?? 'Invalid request')
  return manifestRun(channel, [...new Set(parsed.data.ids)], admin)
}

/** The cross-channel manifest: `channel` in the body, else the channel the picked rows share. */
export async function crossManifestPost(request: NextRequest, admin: AdminJWTPayload): Promise<NextResponse> {
  const parsed = ManifestBody.safeParse(await readJson(request))
  if (!parsed.success) return bad(parsed.error.issues[0]?.message ?? 'Invalid request')
  const ids = [...new Set(parsed.data.ids)]
  let channel: OrderChannel | null = isOrderChannel(parsed.data.channel) ? parsed.data.channel : null
  if (!channel) {
    const rows = await queryMany<{ channel: OrderChannel }>(`SELECT DISTINCT channel FROM marketplace_orders WHERE id = ANY($1::uuid[])`, [ids])
    if (rows.length !== 1) return bad('Pick orders from one channel for a manifest.')
    channel = rows[0].channel
  }
  const refused = await channelWriteGate(admin, channel)
  if (refused) return refused
  return manifestRun(channel, ids, admin)
}

const TestOrderBody = z.object({ channel: z.string(), logistics: z.enum(['marketplace', 'self', 'fba']).optional() })

/** POST { channel, logistics? }: a fake order through the normal ingest, mock and sandbox channels only. */
export async function testOrderPost(request: NextRequest, admin: AdminJWTPayload): Promise<NextResponse> {
  const parsed = TestOrderBody.safeParse(await readJson(request))
  if (!parsed.success || !isOrderChannel(parsed.data.channel)) return bad(`channel must be one of ${ORDER_CHANNELS.join(', ')}`)
  const channel = parsed.data.channel
  const logistics = parsed.data.logistics as Logistics | undefined
  const refused = await channelWriteGate(admin, channel)
  if (refused) return refused
  try {
    const mode = await orderChannelMode(channel)
    if (!mode) return notConnected(channel)
    if (mode === 'live') return bad('Test orders are only available in mock or sandbox mode.', 409)
    const outcome = await runChange(
      {
        channel,
        action: 'test_order.send',
        entityType: 'order',
        summary: `Sent a ${CHANNEL_LABEL[channel]} test order (${mode})`,
        apply: () => sendMockTestOrder(channel, { logistics }),
      },
      actorOf(admin),
      false
    )
    if (!outcome.ok) return bad(outcome.problems.join(' ') || 'Failed', 409)
    return NextResponse.json({ ok: true, message: `Test order ${outcome.result?.orderNumber ?? ''} created.`.replace('  ', ' '), externalOrderId: outcome.result?.externalOrderId })
  } catch (e) {
    return channelError(e)
  }
}

const Piece = z.object({ lineId: z.string().min(1).max(100), good: z.number().int().min(0).max(999), bad: z.number().int().min(0).max(999), remarks: z.string().trim().max(200).optional() })
const ReturnBody = z.object({ id: uuid, action: z.enum(RETURN_ACTIONS), note: z.string().trim().max(500).optional(), pieces: z.array(Piece).max(200).optional() })
const RETURN_VERB = { approve: 'Approved', reject: 'Rejected', pickup: 'Picked up', receive: 'Received', qc_pass: 'QC passed', qc_fail: 'QC failed' } as const

/** POST { id, action: approve | reject | pickup | receive | qc_pass | qc_fail, note? }. QC passed restocks once. */
export async function returnsActionPost(request: NextRequest, channel: OrderChannel, admin: AdminJWTPayload): Promise<NextResponse> {
  const parsed = ReturnBody.safeParse(await readJson(request))
  if (!parsed.success) return bad(parsed.error.issues[0]?.message ?? 'Invalid request')
  const { id, action, note, pieces } = parsed.data
  try {
    const r = await loadReturn(channel, id)
    if (!r) return bad('Return not found', 404)
    const conn = await adapterFor(channel)
    const outcome = await runChange(
      {
        channel,
        action: `return.${action}`,
        entityType: 'return',
        entityId: r.external_return_id,
        summary: `${RETURN_VERB[action]}: ${CHANNEL_LABEL[channel]} return ${r.external_return_id}${note ? ` (${note})` : ''}`,
        before: { status: r.status, restocked: r.restocked },
        validate: () => {
          const p = returnActionProblem(r, action)
          if (p) return [p]
          const decision = RETURN_DECISIONS.find(d => d === action)
          if (!decision) return []
          if (!returnDecisions(r).includes(decision)) return ['Only a self-ship customer return takes this step.']
          return decision !== 'pickup' && !note ? ['Add a comment; Flipkart requires one.'] : []
        },
        apply: () => applyReturnAction(r, action, note ?? null, conn?.adapter ?? null, pieces),
      },
      actorOf(admin),
      false
    )
    if (!outcome.ok) return NextResponse.json({ error: outcome.problems.join(' '), problems: outcome.problems }, { status: 400 })
    if (action === 'qc_pass' && outcome.result?.restocked) pushStockAfterOrderEvent()
    return NextResponse.json({ ok: true, ...outcome.result })
  } catch (e) {
    return channelError(e)
  }
}
