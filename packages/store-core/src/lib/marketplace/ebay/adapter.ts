import type { MarketplaceCreds } from '@/lib/integrations/resolve'
import type { DeliverOrderInput, DocumentKind, InventoryResult, InventoryUpdate, MarketplaceAdapter, MarketplaceDocument, OrderActionInput, OrderActionResult, PushEvent, ReturnActionInput, ShipOrderInput } from '../adapter'
import { eventKey } from '../adapter'
import type { NormalizedOrder } from '../types'
import { ebayEnvOf, ebayKeys, ebayAppToken, ebayUserToken } from './auth'
import { ebayTaskResult, submitToEbay } from './submit'
import { EbayError, ebayClient, type EbayClient } from './client'
import { normalizeEbayOrder, orderCurrency, orderEvent, pollEbayOrders, readEbayOrder, shippable, type EbayNormalizedOrder, type OrderContext } from './orders'
import { buyerRef, parseNotice, parseSignatureHeader, publicKeyFor, verifyEbaySignature } from './notifications'
import { ebayRateSource, type RateSource } from './rates'
import { shipEbayParcel } from './shipping'
import { pushPriceQuantity, type PriceStockRow } from './pricing'
import type { SkuRow } from './listing'
import { CANCEL_REASONS, ebayAfterSale, returnEvent, returnInfoOf, type AfterSale, type CancelReason, type EbayReturn } from './after-sale'
import { parseSites } from './config'
import { assertNoSigningNeeded, dayBoundUtc, ebayMoney, paidOut, type EbaySettlementRow } from './money'
import { limitLeft, sellerIdentity, sellingLimit, type SellingLimit } from './limits'

// eBay as a marketplace: the store's own app keys, orders polled (notices only make it sooner), our own
// courier, listing through the Inventory API, after-sale through GraphQL, money through Finances.

type Obj = Record<string, any>

export interface StoreStanding {
  storeCurrency: string
  storeCountry: string
  /** For the payout pull's day bounds. */
  timeZone?: string
}

export interface EbayAdapterOptions {
  rateSource?: RateSource
  /** The rate an order was first kept at, when it is in this currency. */
  storedRate?: (orderId: string, currency: string) => Promise<number | null>
  /** Each site's returns poll: the failure's words, or null when it worked. */
  returnsPolled?: (site: string, failure: string | null) => Promise<void>
  /** The store's currency, country and GST standing; read when an order is hydrated. */
  standing?: () => Promise<StoreStanding>
  /** The SKU table: our SKUs to eBay's per site, with the offer ids. */
  skuRows?: (ourSkus: string[]) => Promise<SkuRow[]>
  /** Of these SKUs, the ones the store no longer lists on eBay: sent with stock 0. */
  stopped?: (ourSkus: string[]) => Promise<Set<string>>
  /** What eBay took from a stock push, kept so only changes go again and the selling limit can be counted. */
  sent?: (rows: PriceStockRow[]) => Promise<void>
  /** eBay's SKUs (one per site) back to ours, so an order's lines find their product. */
  ourSkus?: (ebaySkus: string[]) => Promise<Map<string, string>>
  perSecond?: number
  retryDelays?: number[]
  sleep?: (ms: number) => Promise<void>
}

export type EbayAdapter = Omit<MarketplaceAdapter, 'channel' | 'normalize' | 'afterOrder'> & {
  readonly channel: 'ebay'
  readonly client: EbayClient
  /** Calls made with the store's app alone (categories, notices' keys). */
  readonly appClient: EbayClient
  normalize(event: PushEvent): EbayNormalizedOrder | null
  afterOrder(orderId: string, order: NormalizedOrder & Partial<Pick<EbayNormalizedOrder, 'ebay'>>): Promise<void>
  /** The signature of a notice, checked against eBay's public key (kept an hour). */
  verifyNotice(rawBody: string, signatureHeader: string | null): Promise<boolean>
  /** Cancellations and returns on a site (the store's first site when none is named). */
  afterSale(site?: string): AfterSale
  money(): ReturnType<typeof ebayMoney>
  settlements(range: { from: string; to: string }): Promise<EbaySettlementRow[]>
  /** The monthly selling limit and what is left, given what the store has listed. */
  limits(used?: { quantity: number; amount: number }): Promise<{ limit: SellingLimit | null; left: ReturnType<typeof limitLeft> | null }>
}

const defaultStanding = async (): Promise<StoreStanding> => ({ storeCurrency: 'USD', storeCountry: 'US' })

export function ebayAdapter(creds: Pick<MarketplaceCreds, 'mode' | 'fields'>, opts: EbayAdapterOptions = {}): EbayAdapter {
  const env = ebayEnvOf(creds.mode)
  const f = creds.fields ?? {}
  const keys = ebayKeys(f)
  const rateSource = opts.rateSource ?? ebayRateSource(f)
  const standing = opts.standing ?? defaultStanding
  const paceKey = `ebay:${env}:${keys.clientId}`
  const client = ebayClient({ env, getToken: force => ebayUserToken(env, f, force), paceKey, perSecond: opts.perSecond, retryDelays: opts.retryDelays, sleep: opts.sleep })
  const appClient = ebayClient({ env, getToken: force => ebayAppToken(env, keys, force), paceKey: `${paceKey}:app`, perSecond: opts.perSecond, retryDelays: opts.retryDelays, sleep: opts.sleep })

  const sites = parseSites(f.sites)
  const mainSite = sites[0]?.id ?? 'EBAY_US'
  const afterSale = (site?: string) => ebayAfterSale(client, site ?? mainSite)

  const context = async (order: Obj): Promise<OrderContext> => {
    const s = await standing()
    const from = orderCurrency(order) ?? s.storeCurrency
    // The first rate of an order stays: a later read uses the one stored with it.
    const kept = opts.storedRate && order.orderId ? await opts.storedRate(String(order.orderId), from) : null
    return { storeCurrency: s.storeCurrency, storeCountry: s.storeCountry, rate: kept ?? (await rateSource(from, s.storeCurrency)) }
  }

  const adapter: EbayAdapter = {
    channel: 'ebay',
    mode: creds.mode === 'sandbox' ? 'sandbox' : 'live',
    // The check is ours: pieces that came back good or bad go through the shared count.
    countsReturnPieces: true,
    client,
    appClient,

    async test() {
      // Before the owner signs in at eBay there is no user token: the keys are checked on their own.
      if (!f.refresh_token) {
        try {
          await ebayAppToken(env, keys, true)
          return { ok: true, message: 'eBay accepted the App ID and Cert ID. Now sign in with eBay to connect the seller account.' }
        } catch (e) {
          return { ok: false, message: e instanceof Error ? e.message : 'eBay could not be reached.' }
        }
      }
      try {
        const p = await client.json({ api: 'account', path: '/sell/account/v1/privilege' })
        const left = p?.sellingLimit
        const limit = left?.amount ? ` Selling limit: ${left.quantity ?? '?'} items, ${left.amount.value} ${left.amount.currency} a month.` : ''
        return { ok: true, message: `Connected to eBay.${limit}` }
      } catch (e) {
        return { ok: false, message: e instanceof Error ? e.message : 'eBay could not be reached.' }
      }
    },

    parsePush(body: unknown): PushEvent[] {
      const n = parseNotice(body)
      if (!n) throw new Error('Not an eBay notification')
      const d = n.data
      const at = n.eventDate
      switch (n.topic) {
        case 'ORDER_CONFIRMATION': {
          const id = String(d.order?.orderId ?? d.orderId ?? '')
          return id ? [{ key: eventKey('ebay', 'notice', n.notificationId || id), type: 'order_notice', externalOrderId: id, occurredAt: at, payload: { orderId: id } }] : []
        }
        case 'ORDER_CANCELLATION_ACTIVITY':
        case 'ORDER_RETURN_ACTIVITY':
        case 'ORDER_INQUIRY_ACTIVITY': {
          const id = String(d.orderCancellation?.orderId ?? d.orderReturn?.orderId ?? d.orderInquiry?.orderId ?? d.orderId ?? '')
          const type = n.topic === 'ORDER_RETURN_ACTIVITY' ? 'return_notice' : n.topic === 'ORDER_CANCELLATION_ACTIVITY' ? 'cancel_notice' : 'inquiry_notice'
          // Ids only: the notice may name the buyer, and the event log keeps what it is given.
          const returnId = d.orderReturn?.returnId ?? d.returnId ?? null
          return [{ key: eventKey('ebay', type, n.notificationId), type, externalOrderId: id || null, occurredAt: at, payload: { orderId: id || null, orderReturn: returnId ? { returnId: String(returnId) } : null } }]
        }
        case 'AUTHORIZATION_REVOCATION':
          return [{ key: eventKey('ebay', 'revoked', n.notificationId), type: 'revoked', externalOrderId: null, occurredAt: at, payload: { revokeReason: d.revokeReason ?? null } }]
        case 'MARKETPLACE_ACCOUNT_DELETION':
          return [{ key: eventKey('ebay', 'deletion', n.notificationId), type: 'account_deletion', externalOrderId: null, occurredAt: at, payload: { buyerRef: buyerRef(d.username) } }]
        default:
          return []
      }
    },

    async hydrate(event) {
      const read = async (id: string) => {
        const order = await readEbayOrder(client, id)
        if (!opts.ourSkus || !Array.isArray(order?.lineItems)) return order
        const map = await opts.ourSkus(order.lineItems.map((li: Obj) => String(li.sku ?? '')).filter(Boolean))
        return { ...order, lineItems: order.lineItems.map((li: Obj) => (map.has(li.sku) ? { ...li, sku: map.get(li.sku), ebaySku: li.sku } : li)) }
      }
      if (event.type === 'return' || event.type === 'return_notice') {
        const p = event.payload as Obj
        const id = String(p.orderReturn?.returnId ?? '')
        if (!id) return event
        const ret = event.type === 'return' ? p.orderReturn : await afterSale().returnById(id)
        const orderId = ret.orderId ?? event.externalOrderId
        if (!orderId) throw new EbayError(`eBay names no order for return ${id}.`, 404)
        const order = await read(String(orderId))
        return { ...event, type: 'return', externalOrderId: String(orderId), payload: { order, ctx: await context(order), orderReturn: ret } }
      }
      if (event.type === 'cancel_notice' && event.externalOrderId) return adapter.hydrate!({ ...event, type: 'order_notice' })
      if (event.type !== 'order' && event.type !== 'order_notice') return event
      const order = await read(String(event.externalOrderId))
      if (!order?.orderId) throw new EbayError(`eBay returned no order ${event.externalOrderId}.`, 404)
      return { ...event, type: 'order', occurredAt: order.lastModifiedDate ?? event.occurredAt, payload: { order, ctx: await context(order) } }
    },

    normalize(event) {
      if (event.type !== 'order' && event.type !== 'return') return null
      const p = event.payload as Obj
      if (!p?.ctx) throw new Error('eBay order read without its context; hydrate first')
      const o = normalizeEbayOrder(p.order, p.ctx, event.occurredAt)
      if (!o || event.type !== 'return') return o
      const ret = p.orderReturn as EbayReturn | undefined
      if (!ret?.returnId) return o
      const info = returnInfoOf(ret)
      // Only a return of every piece makes the order returned; a part return leaves it as it is.
      const whole = o.lines.every(l => (info.pieces?.[l.lineId] ?? 0) >= l.quantity)
      return { ...o, status: whole ? 'returned' : o.status, eventAt: ret.requestedAt ?? o.eventAt, returnInfo: info }
    },

    async pollOrders(since: Date) {
      const events = await pollEbayOrders(client, since)
      // Returns run through GraphQL per site; a failure there never holds the orders back.
      for (const site of sites.length ? sites.map(x => x.id) : [mainSite]) {
        try {
          for (const r of await afterSale(site).returns()) events.push(returnEvent(r))
          await opts.returnsPolled?.(site, null)
        } catch (e) {
          const why = e instanceof Error ? e.message : 'unknown'
          console.warn('[ebay] returns poll failed', site, why)
          // Staff hear of it through the channel's alerts.
          await opts.returnsPolled?.(site, why).catch(() => {})
        }
      }
      return events
    },

    async returnAction(input: ReturnActionInput) {
      try {
        const a = afterSale()
        if (input.action === 'approve') await a.approveReturn(input.externalReturnId, input.note)
        else if (input.action === 'reject') await a.declineReturn(input.externalReturnId, input.note ?? '')
        else if (input.action === 'receive') await a.returnReceived(input.externalReturnId)
        // eBay has no check step: the check is recorded here only.
        else if (input.action !== 'qc_pass' && input.action !== 'qc_fail') return { ok: false, message: 'eBay has no such step for a return.' }
        return { ok: true }
      } catch (e) {
        return { ok: false, message: e instanceof Error ? e.message : 'eBay refused this.' }
      }
    },

    afterSale,

    money: () => ebayMoney(client, mainSite),

    async settlements(range) {
      // Only a seller registered outside the UK and EU can read money without signed calls.
      assertNoSigningNeeded((await sellerIdentity(client).catch(() => null))?.country ?? null)
      const m = ebayMoney(client, mainSite)
      const s = await standing()
      const zone = s.timeZone ?? 'UTC'
      const rows: EbaySettlementRow[] = []
      const payouts = await m.payouts({ from: dayBoundUtc(range.from, zone), to: dayBoundUtc(range.to, zone, true) })
      for (const p of payouts.filter(paidOut)) {
        // In the store's currency at the payout day's rate (or the typed one); without it the payout is left out of the sums.
        const rate = p.currency && p.currency !== s.storeCurrency ? await rateSource(p.currency, s.storeCurrency).catch(() => null) : null
        for (const r of await m.transactions(p.payoutId)) rows.push(rate ? { ...r, storeNet: Math.round(r.net * rate * 100) / 100 } : r)
      }
      return rows
    },

    async limits(used) {
      const limit = await sellingLimit(client)
      return { limit, left: limit && used ? limitLeft(limit, used) : null }
    },

    async ack() {},

    async submitListings(rows) {
      const { taskId } = await submitToEbay(rows, { client, appClient, fields: f, storeCurrency: (await standing()).storeCurrency, rateSource })
      return { taskId }
    },
    listingTask: ebayTaskResult,

    async shipOrder(input: ShipOrderInput): Promise<OrderActionResult> {
      const order = await readEbayOrder(client, input.externalOrderId)
      if (!shippable(order)) return { ok: false, message: 'This eBay order is not paid, failed or refunded, or was cancelled. It must not be shipped.' }
      const items: Obj[] = Array.isArray(order.lineItems) ? order.lineItems : []
      const wanted = input.lineIds?.length ? items.filter(li => input.lineIds!.includes(String(li.lineItemId))) : items
      const lines = wanted.map(li => ({ lineItemId: String(li.lineItemId), quantity: Number(li.quantity) || 1 }))
      try {
        const { fulfillmentId } = await shipEbayParcel(client, { orderId: input.externalOrderId, lines, tracking: input.tracking })
        return {
          ok: true,
          status: 'shipped',
          shipment: { packetId: fulfillmentId, trackingNumber: input.tracking.trackingNumber, courier: input.tracking.courier, trackingUrl: input.tracking.trackingUrl ?? null, lineIds: lines.map(l => l.lineItemId), shipConfirmedAt: new Date().toISOString(), confirmError: null },
        }
      } catch (e) {
        return { ok: false, message: e instanceof Error ? e.message : 'eBay did not take the tracking number.' }
      }
    },

    async markDelivered(_input: DeliverOrderInput): Promise<OrderActionResult> {
      // eBay learns delivery from the courier's tracking; nothing to send.
      return { ok: true, status: 'delivered' }
    },

    async orderAction(input: OrderActionInput): Promise<OrderActionResult> {
      if (input.action === 'accept') return { ok: true, status: 'accepted', message: 'A paid eBay order is binding; nothing to accept.' }
      if (input.action === 'cancel') {
        const reason = (CANCEL_REASONS as readonly string[]).includes(String(input.reason)) ? (input.reason as CancelReason) : null
        if (!reason) return { ok: false, message: 'Choose why the order is cancelled: the buyer asked, out of stock, address problems, or not paid. Out of stock counts against your eBay standing.' }
        try {
          await afterSale().cancelOrder(input.externalOrderId, reason)
          return { ok: true, status: 'cancelled' }
        } catch (e) {
          return { ok: false, message: e instanceof Error ? e.message : 'eBay refused the cancellation.' }
        }
      }
      return { ok: false, message: 'eBay has no such step for an order.' }
    },

    async pushInventory(updates: InventoryUpdate[]): Promise<InventoryResult[]> {
      const rows = opts.skuRows ? await opts.skuRows(updates.map(u => u.sku)) : []
      const stopped = opts.stopped ? await opts.stopped(updates.map(u => u.sku)) : new Set<string>()
      const send = updates.flatMap(u =>
        rows.filter(r => r.ourSku === u.sku && r.offerId).map(r => ({ ebaySku: r.ebaySku, offerId: r.offerId!, quantity: stopped.has(u.sku) ? 0 : u.quantity }))
      )
      const results = send.length ? await pushPriceQuantity(client, send) : []
      if (opts.sent) await opts.sent(send.filter(r => results.some(x => x.ebaySku === r.ebaySku && x.ok)))
      return updates.map(u => {
        const mine = rows.filter(r => r.ourSku === u.sku && r.offerId)
        if (!mine.length) return { sku: u.sku, ok: false, error: 'This product is not listed on eBay yet.' }
        const bad = results.filter(x => mine.some(r => r.ebaySku === x.ebaySku) && !x.ok)
        return bad.length ? { sku: u.sku, ok: false, error: bad.map(b => b.error).join(' ') } : { sku: u.sku, ok: true }
      })
    },

    async document(_kind: DocumentKind): Promise<MarketplaceDocument> {
      throw new EbayError('eBay makes no label or invoice for this store: print them here with your own courier.', 0)
    },

    async handleEvent(event) {
      if (event.type !== 'account_deletion') return false
      const ref = (event.payload as Obj)?.buyerRef
      if (typeof ref === 'string' && ref) await (await import('./store')).forgetBuyer(ref)
      return true
    },

    async afterOrder(orderId, order) {
      if (order?.ebay) await (await import('./store')).recordOrderExtras(orderId, { ebay: order.ebay })
    },

    async verifyNotice(rawBody, signatureHeader) {
      const header = parseSignatureHeader(signatureHeader)
      if (!header) return false
      try {
        const key = await publicKeyFor(header.kid, async kid => {
          const res = await appClient.json({ api: 'notification', path: `/commerce/notification/v1/public_key/${encodeURIComponent(kid)}` })
          return String(res?.key ?? '')
        })
        return verifyEbaySignature(rawBody, header, key)
      } catch {
        return false
      }
    },
  }
  return adapter
}

export { orderEvent }
