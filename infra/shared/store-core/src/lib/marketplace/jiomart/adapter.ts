import { DEFAULT_CURRENCY } from '@jeffi/i18n'
import type { MarketplaceCreds } from '@/lib/integrations/resolve'
import { AdapterUnavailableError, type InventoryResult, type MarketplaceAdapter, type MarketplaceDocument, type OrderActionInput, type OrderActionResult, type PushEvent } from '../adapter'
import { marketplaceRequest } from '../http'
import { pickArr, pickNum, pickStr } from '../mapping'
import type { NormalizedOrder, OrderChannel } from '../types'
import { KonnectError, inRun, isObj, konnectClient, konnectList, type KonnectClient, type Obj } from '../konnect/client'
import { noticeValid, type NoticeSecret } from '../konnect/notices'
import { KONNECT_ORDER, konnectEvents, konnectInvoice, konnectOrderId, konnectStatus, normalizeKonnectOrder, readKonnectOrder } from '../konnect/orders'
import { JIOMART, JIOMART_KONNECT_CODE, connectVia, jiomartFieldProblems, locationIds } from './channel'
import { recordJiomartInvoice } from './gst'
import { REPORT_RETURN_EVENT, type ReportReturn } from './order-report'
import { correctFromReport, recordReportReturn } from './report-orders'

// The JioMart adapter. Through Konnect: sign-in, orders by polling (and notices that only make us read an order
// again), accept, our invoice number, courier, pack, label and invoice, dispatch, own courier, cancel before
// invoicing, returns received and checked, price and stock per location. With files: nothing is called; orders
// come from the portal's report (orders-report.ts) and actions only record.

export const JIOMART_NO_API = 'You connected JioMart with files: do this on the JioMart seller portal, then read its report in here.'

// The documented order of steps: confirm → invoiceUpdate → courierDetails → pack → labels → dispatch.
// Cancel reason codes aren't published; this one stands until a test account names the right one.
export const KONNECT_CANCEL_REASON = { default: '1', out_of_stock: '1' } as Record<string, string>
// Return codes are documented (122, 118, 113, 106, 110, 120, 124) without their meaning; a bad piece uses this one.
export const KONNECT_BAD_QC_REASON = '122'

// How far back a poll looks for state changes of orders placed earlier (Konnect filters by order date).
export const POLL_LOOKBACK_DAYS = 20
const POLL_STATES = ['CREATED', 'CONFIRMED', 'PROCESSING', 'COMPLETED', 'TRANSIT', 'DELIVERED', 'CANCELLED', 'RETURN_PROCESSING', 'RETURN_DELIVERED', 'CREDIT_NOTE_GENERATED', 'RTO_INITIATED', 'RTO_DELIVERED']

const channel: OrderChannel = JIOMART

export interface JiomartAdapterOptions {
  /** Our invoice for an order, numbered when Konnect and JioMart issued none (lib/marketplace/jiomart/gst.ts). */
  invoiceFor?: (externalOrderId: string) => Promise<{ number: string; date?: string | null } | null>
  /** Store currency for price rows. */
  currency?: string
}

type Creds = Pick<MarketplaceCreds, 'mode' | 'fields'> & Partial<Pick<MarketplaceCreds, 'session'>> & NoticeSecret

export function jiomartKonnect(creds: Creds): KonnectClient {
  const f = creds.fields ?? {}
  const expiresAt = Number(creds.session?.konnect_token_expires_at)
  return konnectClient({
    env: creds.mode === 'live' ? 'live' : 'test',
    username: f.konnect_username ?? '',
    password: f.konnect_password ?? '',
    host: f.konnect_host || null,
    channel: JIOMART_KONNECT_CODE,
    session: creds.session?.konnect_token && Number.isFinite(expiresAt) ? { token: creds.session.konnect_token, expiresAt } : null,
  })
}

const fail = (e: unknown): OrderActionResult => ({ ok: false, message: e instanceof Error ? e.message : String(e) })
const runError = (e: unknown) => (e instanceof KonnectError ? new KonnectError(inRun(e.message), e.status) : e)

function itemsOf(rec: Obj | null, lineIds?: string[]): { orderItemId: string; quantity: number }[] {
  return pickArr(rec, KONNECT_ORDER.items)
    .filter(isObj)
    .map(i => ({ orderItemId: pickStr(i, KONNECT_ORDER.item.id) ?? '', quantity: Math.max(1, Math.round(pickNum(i, KONNECT_ORDER.item.quantity) ?? 1)) }))
    .filter(i => i.orderItemId && (!lineIds?.length || lineIds.includes(i.orderItemId)))
}

async function fetchDocument(got: { contentType: string; body: Buffer } | { url: string }, filename: string): Promise<MarketplaceDocument> {
  if ('body' in got) return { contentType: got.contentType, filename, body: got.body }
  if (!/^https:\/\//i.test(got.url)) throw new KonnectError('Fynd Konnect gave a document address that is not https; open it on Konnect.', 502)
  const res = await marketplaceRequest({ url: got.url, headers: { Accept: 'application/pdf' }, timeoutMs: 30_000 })
  return { contentType: res.headers.get('content-type') || 'application/pdf', filename, body: Buffer.from(await res.arrayBuffer()) }
}

// Orders placed before the way of connecting changed are updated, never written anew.
function sinceSwitch(creds: Creds, o: NormalizedOrder | null): NormalizedOrder | null {
  const since = creds.fields?.connect_via_since
  return o && since ? { ...o, noCreateBefore: since } : o
}

// After an order is written: a later report corrects it, then JioMart's own invoice goes on it, or ours stays.
async function afterOrder(orderId: string, order: NormalizedOrder): Promise<void> {
  await correctFromReport(orderId, order)
  await recordJiomartInvoice(order)
}

// A return row of the report is a return of the order, whichever way the store connects.
async function handleEvent(event: PushEvent): Promise<boolean> {
  if (event.type !== REPORT_RETURN_EVENT) return false
  await recordReportReturn(event.payload as ReportReturn)
  return true
}

/** The file-only adapter: reads what is imported, calls nobody. */

function filesAdapter(creds: Creds): MarketplaceAdapter {
  const noApi = () => Promise.reject(Object.assign(new AdapterUnavailableError(channel, JIOMART_NO_API), { status: 409 }))
  return {
    channel,
    afterOrder,
    handleEvent,
    mode: creds.mode === 'sandbox' ? 'sandbox' : 'live',
    fileOnly: true,
    countsReturnPieces: true,
    async test() {
      return { ok: true, message: 'Saved. With files nothing is checked with JioMart: read the portal’s Order & Return Report in here.' }
    },
    parsePush() {
      return []
    },
    normalize(event) {
      return sinceSwitch(creds, normalizeKonnectOrder(channel, JIOMART_KONNECT_CODE, event.payload, event))
    },
    async ack() {},
    pushInventory: noApi,
    orderAction: noApi,
    document: noApi,
  }
}

export function jiomartAdapter(creds: Creds, opts: JiomartAdapterOptions = {}): MarketplaceAdapter {
  if (connectVia(creds.fields) === 'files') return filesAdapter(creds)
  const client = jiomartKonnect(creds)
  const locations = locationIds(creds.fields)
  const primary = locations[0] ?? ''

  const current = async (input: Pick<OrderActionInput, 'externalOrderId' | 'raw'>, hint = ''): Promise<Obj | null> => {
    // The stored copy is from when the order came in; after a step of ours it is stale, so read Konnect again.
    const raw = input.raw
    if (isObj(raw) && konnectOrderId(raw) === input.externalOrderId && pickArr(raw, KONNECT_ORDER.items).length && (!hint || konnectStatus(raw) === hint)) return raw
    return readKonnectOrder(client, input.externalOrderId, hint)
  }

  const one = async (results: Promise<{ key: string; ok: boolean; error?: string }[]>, status: OrderActionResult['status'], extra: Partial<OrderActionResult> = {}): Promise<OrderActionResult> => {
    const r = (await results)[0]
    return r?.ok ? { ok: true, status, ...extra } : { ok: false, message: r?.error ?? 'Fynd Konnect did not take the request.' }
  }

  async function pack(input: OrderActionInput): Promise<OrderActionResult> {
    const id = input.externalOrderId
    const rec = await current(input, 'CONFIRMED')
    if (!rec) return { ok: false, message: 'Fynd Konnect does not show this order as accepted. Accept it first, or check it on Konnect.' }
    const step = konnectStatus(rec)
    if (step === 'CONFIRMED') {
      const theirs = konnectInvoice(rec)
      const ours = theirs ? null : await opts.invoiceFor?.(id)
      if (!theirs && !ours) return { ok: false, message: 'Number the invoice of this order first; JioMart needs our invoice number before packing.' }
      if (ours) {
        const p = input.packet
        const packages = p && p.weightGrams ? [{ packageId: id, packageLengthCm: p.lengthCm, packageWidthCm: p.breadthCm, packageHeightCm: p.heightCm, packageWeightGms: p.weightGrams }] : undefined
        const sent = await one(client.invoiceUpdate([{ orderId: id, invoiceNumber: ours.number, invoiceType: 'sale', orderItems: itemsOf(rec, input.lineIds), ...(packages ? { packages } : {}) }]), 'accepted')
        if (!sent.ok) return sent
      }
    }
    const courier = await client.courierDetails(id)
    const packed = await one(client.pack([id]), 'packed')
    if (!packed.ok) return packed
    return { ok: true, status: 'packed', shipment: { packetId: id, trackingNumber: courier.awbNumber[0] ?? null, courier: courier.courierName, lineIds: input.lineIds ?? [] } }
  }

  return {
    channel,
    afterOrder,
    handleEvent,
    countsReturnPieces: true,
    mode: creds.mode === 'sandbox' ? 'sandbox' : 'live',
    // Prices go out with the stock, to the location that carries it; a price above MRP is refused here.
    async pushPrices(updates) {
      const rows = updates.map(u => ({ sku: u.sku, price: u.price, mrp: Number(u.mrp) || 0, location: u.warehouseId ?? null }))
      const res = await jiomartPushPrices(client, rows, { locations, currency: updates[0]?.currency || opts.currency || DEFAULT_CURRENCY })
      return res.map(r => ({ sku: r.sku, warehouseId: r.location, ok: r.ok, ...(r.error ? { error: r.error } : {}) }))
    },
    async test() {
      const missing = jiomartFieldProblems(creds.fields, creds.mode === 'live')
      if (missing.length) return { ok: false, message: missing.join(' ') }
      try {
        client.forget()
        await client.signIn()
        await client.listings({ pageNo: 1, pageSize: 1 })
      } catch (e) {
        return { ok: false, message: e instanceof Error ? e.message : 'Fynd Konnect could not be reached.' }
      }
      return { ok: true, message: `Fynd Konnect accepted the sign-in (${creds.mode === 'live' ? 'live' : 'test'} account).` }
    },
    session() {
      const s = client.session()
      return s ? { konnect_token: s.token, konnect_token_expires_at: String(s.expiresAt) } : null
    },
    verifyPush(input) {
      return noticeValid(input, creds)
    },
    parsePush(body) {
      return konnectEvents(body, 'push')
    },
    async hydrate(event: PushEvent) {
      // A polled record is fresh; a row of the portal's report is what the seller downloaded.
      if (!event.externalOrderId || event.type.startsWith('poll:') || event.type.startsWith('report:')) return event
      const hint = konnectStatus(event.payload)
      const rec = await readKonnectOrder(client, event.externalOrderId, hint).catch(e => Promise.reject(runError(e)))
      if (!rec) throw new KonnectError('Fynd Konnect does not show this order yet; it is read again on the next run.', 404)
      return { ...event, payload: rec }
    },
    normalize(event) {
      return sinceSwitch(creds, normalizeKonnectOrder(channel, JIOMART_KONNECT_CODE, event.payload, event))
    },
    async ack() {},
    async pollOrders(since) {
      const now = new Date()
      const early = new Date(Math.min(since.getTime(), now.getTime() - POLL_LOOKBACK_DAYS * 86_400_000))
      const events: PushEvent[] = []
      const failures: unknown[] = []
      for (const state of POLL_STATES) {
        try {
          for (let page = 1; page <= 20; page++) {
            const res = await client.shipments({ orderStatus: state, from: state === 'CREATED' ? since : early, to: now, pageNumber: page })
            const list = konnectList(res)
            events.push(...konnectEvents(list, 'poll'))
            if (list.length < 50 && !pickStr(res, ['page.has_next', 'hasNext'])) break
          }
        } catch (e) {
          failures.push(e)
        }
      }
      if (failures.length === POLL_STATES.length) throw runError(failures[0])
      return events
    },
    async pushInventory(updates) {
      const rows = updates.map(u => ({ location_id: u.warehouseId || primary, sku: u.sku, quantity: Math.max(0, Math.floor(u.quantity)) }))
      const missing = rows.filter(r => !r.location_id)
      const res = await client.updateInventory(rows.filter(r => r.location_id))
      const out: InventoryResult[] = res.map(r => ({ sku: r.key, warehouseId: r.location ?? null, ok: r.ok, ...(r.error ? { error: inRun(r.error) } : {}) }))
      for (const r of missing) out.push({ sku: r.sku, warehouseId: null, ok: false, error: 'Enter a selling location ID in the JioMart settings.' })
      return out
    },
    async orderAction(input) {
      const id = input.externalOrderId
      try {
        if (input.action === 'accept') {
          const rec = await current(input, 'CREATED')
          const items = itemsOf(rec, input.lineIds)
          if (!items.length) return { ok: false, message: 'Fynd Konnect shows nothing left to accept on this order.' }
          return one(client.confirm([{ orderId: id, orderItems: items }]), 'accepted')
        }
        if (input.action === 'pack') return await pack(input)
        if (input.action === 'ready_to_dispatch') return one(client.dispatch([id]), 'ready_to_dispatch')
        // reject and cancel: Konnect cancels only before the invoice.
        const rec = await current(input)
        const step = rec ? konnectStatus(rec) : ''
        if (rec && step !== 'CREATED' && step !== 'CONFIRMED')
          return { ok: false, message: 'JioMart lets a seller cancel only before the invoice. This order is invoiced: ask JioMart seller support to cancel it.' }
        const reasonCode = (input.reason && KONNECT_CANCEL_REASON[input.reason]) || (input.reason && /^\d+$/.test(input.reason) ? input.reason : KONNECT_CANCEL_REASON.default)
        return one(client.cancel([{ orderId: id, orderItems: itemsOf(rec, input.lineIds), reasonCode }]), input.action === 'reject' ? 'rejected' : 'cancelled')
      } catch (e) {
        return fail(e)
      }
    },
    async shipOrder(input) {
      try {
        // A self-shipped order JioMart did not invoice gets ours, like every order, before it leaves.
        const rec = await readKonnectOrder(client, input.externalOrderId, '')
        if (rec && !konnectInvoice(rec) && opts.invoiceFor) {
          const ours = await opts.invoiceFor(input.externalOrderId)
          if (!ours) return { ok: false, message: 'Number the invoice of this order first; JioMart needs it before the parcel leaves.' }
          const sent = await one(client.invoiceUpdate([{ orderId: input.externalOrderId, invoiceNumber: ours.number, invoiceType: 'sale', orderItems: itemsOf(rec, input.lineIds) }]), 'packed')
          if (!sent.ok) return sent
        }
        const t = input.tracking
        return await one(client.ownCourier([{ orderId: input.externalOrderId, awbNumber: t.trackingNumber, courierName: t.courier, autoDispatch: true }]), 'shipped', {
          shipment: { packetId: input.externalOrderId, trackingNumber: t.trackingNumber, courier: t.courier, trackingUrl: t.trackingUrl ?? null },
        })
      } catch (e) {
        return fail(e)
      }
    },
    async markDelivered(input) {
      try {
        return await one(client.setStatus([{ orderId: input.externalOrderId, orderStatus: 'DELIVERED' }]), 'delivered')
      } catch (e) {
        return fail(e)
      }
    },
    async document(kind, externalOrderId) {
      if (kind === 'manifest') throw Object.assign(new AdapterUnavailableError(channel, 'JioMart closes the manifest itself when the courier collects; there is no manifest to print.'), { status: 409 })
      const got = kind === 'label' ? await client.label(externalOrderId) : await client.invoicePdf(externalOrderId)
      return fetchDocument(got, `jiomart-${kind}-${externalOrderId}.pdf`)
    },
    async returnAction(input) {
      if (input.action !== 'qc_pass' && input.action !== 'qc_fail' && input.action !== 'receive')
        return { ok: false, message: 'JioMart decides returns itself; record the goods when they come back.' }
      // A parcel that came back undelivered, or a return only we recorded, is checked in here alone.
      if (input.returnType === 'rto' || /^(RTO|RET)-/.test(input.externalReturnId)) return { ok: true }
      const orderId = input.externalOrderId || input.externalReturnId.replace(/-(R|RTO)(-.*)?$/, '')
      try {
        // Piece by piece: one line of 2 can be 1 good and 1 bad.
        if (input.pieces?.length && input.action !== 'receive')
          return jiomartReturnChecked(client, orderId, input.pieces.map(p => ({ orderItemId: p.lineId, good: p.good, bad: p.bad, remarks: p.remarks ?? input.note })))
        const rec = await readKonnectOrder(client, orderId, 'RETURN_DELIVERED')
        const bad = input.action === 'qc_fail'
        const items = itemsOf(rec).map(i => ({ ...i, badQc: bad, ...(bad ? { reasonCode: KONNECT_BAD_QC_REASON, remarks: input.note?.slice(0, 200) } : {}) }))
        if (!items.length) return { ok: false, message: 'Fynd Konnect shows no returned pieces on this order yet.' }
        const r = (await client.returnReceived([{ orderId, orderItems: items }]))[0]
        return r?.ok ? { ok: true } : { ok: false, message: r?.error }
      } catch (e) {
        return { ok: false, message: (e as Error).message }
      }
    },
  }
}

/** Pieces that came back, each good or bad: one order item of 2 can be 1 good and 1 bad. */
export async function jiomartReturnChecked(
  client: KonnectClient,
  orderId: string,
  pieces: { orderItemId: string; good: number; bad: number; remarks?: string }[]
): Promise<{ ok: boolean; message?: string }> {
  const items = pieces.flatMap(p => [
    ...(p.good > 0 ? [{ orderItemId: p.orderItemId, quantity: p.good, badQc: false }] : []),
    ...(p.bad > 0 ? [{ orderItemId: p.orderItemId, quantity: p.bad, badQc: true, reasonCode: KONNECT_BAD_QC_REASON, remarks: p.remarks?.slice(0, 200) }] : []),
  ])
  if (!items.length) return { ok: false, message: 'Say how many pieces came back good and how many bad.' }
  const r = (await client.returnReceived([{ orderId, orderItems: items }]))[0]
  return r?.ok ? { ok: true } : { ok: false, message: r?.error ?? 'Fynd Konnect did not take the return.' }
}

/** Prices per location, 500 rows a call. `esp` above `mrp` is refused here, before Konnect sees it. */
export async function jiomartPushPrices(
  client: KonnectClient,
  rows: { sku: string; price: number; mrp: number; location?: string | null }[],
  opts: { locations: string[]; currency: string }
) {
  const out: { sku: string; location: string | null; ok: boolean; error?: string }[] = []
  const send: { location_id: string; sku: string; esp: number; mrp: number; currency: string }[] = []
  for (const r of rows) {
    const where = r.location ? [r.location] : opts.locations.slice(0, 1)
    if (!where.length) out.push({ sku: r.sku, location: null, ok: false, error: 'Enter a selling location ID in the JioMart settings.' })
    else if (!(r.mrp > 0) || r.price > r.mrp) out.push({ sku: r.sku, location: where[0], ok: false, error: 'The selling price is above the MRP; JioMart refuses that.' })
    else for (const l of where) send.push({ location_id: l, sku: r.sku, esp: Math.round(r.price * 100) / 100, mrp: Math.round(r.mrp * 100) / 100, currency: opts.currency })
  }
  for (const r of await client.updatePrice(send)) out.push({ sku: r.key, location: r.location ?? null, ok: r.ok, ...(r.error ? { error: r.error } : {}) })
  return out
}
