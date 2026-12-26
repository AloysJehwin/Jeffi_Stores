import type { Finding } from '@/lib/channels/alerts-engine'
import { createHash } from 'crypto'
import type { PacketDimensions, PickupSlot, TrackingInput } from './fulfilment-contract'
import { CHANNEL_LABEL, type Logistics, type MarketplaceMode, type MarketStatus, type NormalizedOrder, type OrderChannel, type ShipmentInfo } from './types'

// What every marketplace integration provides. Required methods cover orders and stock; listings,
// manifests, returns and settlements are optional because a marketplace may not offer the API.

/** One event out of a push body, before it is stored. `key` makes replays a no-op. */
export interface PushEvent {
  key: string
  type: string
  externalOrderId: string | null
  occurredAt: string | null
  payload: unknown
}

export interface InventoryUpdate {
  sku: string
  quantity: number
  warehouseId?: string | null
}

export interface InventoryResult {
  sku: string
  warehouseId?: string | null
  ok: boolean
  error?: string
}

/** A selling price in the store's currency; a channel that sells in another one converts it itself (eBay). */
export interface PriceUpdate {
  sku: string
  price: number
  /** The printed maximum price, for channels that want it with the price (JioMart). */
  mrp?: number | null
  currency: string
  warehouseId?: string | null
}

export type PriceResult = InventoryResult

export type OrderActionKind = 'accept' | 'reject' | 'pack' | 'ready_to_dispatch' | 'cancel'

export interface OrderActionInput {
  action: OrderActionKind
  externalOrderId: string
  /** Marketplace line ids; all lines when omitted. */
  lineIds?: string[]
  /** Where the order stands, for marketplaces whose calls depend on it (Myntra). */
  status?: MarketStatus
  packetId?: string | null
  trackingNumber?: string | null
  raw?: unknown
  reason?: string
  /** Packed dimensions for RTD, when the marketplace asks for them. */
  packet?: Partial<PacketDimensions>
  /** Easy Ship pickup slot chosen for ready_to_dispatch. */
  pickupSlotId?: string
  /** GST % per marketplace line id, from our catalogue (Flipkart's pack call asks for it). */
  lineTaxRates?: Record<string, number>
}

/** Self-ship dispatch and delivery: our own courier's tracking goes to the marketplace. */
export interface ShipOrderInput {
  externalOrderId: string
  lineIds?: string[]
  tracking: TrackingInput
  logistics: Logistics
}

export interface DeliverOrderInput {
  externalOrderId: string
  lineIds?: string[]
  deliveredAt?: string
}

export interface OrderActionResult {
  ok: boolean
  status?: MarketStatus
  shipment?: ShipmentInfo | null
  message?: string
  raw?: unknown
}

export type DocumentKind = 'label' | 'invoice' | 'manifest'

export interface MarketplaceDocument {
  contentType: string
  filename: string
  body: Buffer
}

export interface ListingRow {
  sku: string
  styleId?: string | null
  attributes: Record<string, string | number | null>
}

export interface ListingTaskResult {
  taskId: string
  status: 'pending' | 'processing' | 'done' | 'partial' | 'failed'
  rows: { sku: string; ok: boolean; listingRef?: string | null; issues?: string[] }[]
  raw?: unknown
}

/** Steps taken before the goods move (Flipkart self-ship returns). */
export const RETURN_DECISIONS = ['approve', 'reject', 'pickup'] as const
export type ReturnDecision = (typeof RETURN_DECISIONS)[number]

export interface ReturnActionInput {
  externalReturnId: string
  /** The order the return belongs to, as the marketplace numbers it. */
  externalOrderId?: string | null
  returnType?: 'customer' | 'rto' | null
  action: ReturnDecision | 'receive' | 'qc_pass' | 'qc_fail'
  note?: string
  /** QC piece by piece (JioMart): per returned line, how many came back good and how many bad. */
  pieces?: ReturnPiece[]
}

export interface ReturnPiece {
  lineId: string
  good: number
  bad: number
  remarks?: string
}

export interface SettlementRow {
  settlementRef: string
  externalOrderId?: string | null
  externalLineId?: string | null
  lineType: 'sale' | 'refund' | 'fee' | 'commission' | 'tax' | 'adjustment' | 'other'
  gross: number
  commission: number
  fees: number
  taxWithheld: number
  net: number
  postedOn?: string | null
  /** The payout's currency when it is not the store's (eBay pays in the site's or the seller's currency). */
  currency?: string | null
  /** The line's net in the store's currency, when `currency` is another one (written as breakdown.store_net). */
  storeNet?: number | null
  raw?: unknown
}

export interface MarketplaceAdapter {
  readonly channel: OrderChannel
  readonly mode: MarketplaceMode
  /** No seller API: the owner works from the marketplace's own files and portal; actions here only record. */
  readonly fileOnly?: boolean
  /** Checks the credentials with a cheap authenticated call. */
  test(): Promise<{ ok: boolean; message: string }>
  /** Splits a push body into events. Throws on a body the marketplace would never send. */
  parsePush(body: unknown, headers: Headers): PushEvent[]
  /** Fills in what a notification or poll leaves out, before normalize (Flipkart reads the shipment). */
  hydrate?(event: PushEvent): Promise<PushEvent>
  /** The order an event describes, or null for events that are not about an order. */
  normalize(event: PushEvent): NormalizedOrder | null
  /** An event about no order (an account deletion): handled here instead of normalize; true when it was. */
  handleEvent?(event: PushEvent): Promise<boolean>
  /** After the order an event describes was written: what the channel keeps beside it (eBay: the currency paid in, the label address). */
  afterOrder?(orderId: string, order: NormalizedOrder): Promise<void>
  /** The channel's own step at the end of each sync run (prices, limits): counts for the run, findings for its alerts. */
  afterSync?(): Promise<{ counts?: Record<string, number>; findings?: Finding[] }>
  /** Tokens test() obtained that must be kept with the credentials. */
  session?(): Record<string, string> | null
  /** Tells the marketplace the orders were received, where it expects that: called after polled orders are stored. */
  ack(externalOrderIds: string[]): Promise<void>
  /** Absolute quantities. */
  pushInventory(updates: InventoryUpdate[]): Promise<InventoryResult[]>
  /** Prices apart from the listing, where the channel takes them so. Absent = prices travel with the listing. */
  pushPrices?(updates: PriceUpdate[]): Promise<PriceResult[]>
  /** A return is checked piece by piece: good pieces come back into stock, bad ones don't. */
  countsReturnPieces?: boolean
  orderAction(input: OrderActionInput): Promise<OrderActionResult>
  /** Self-ship: tell the marketplace the order left with our courier's tracking. Absent = portal only. */
  shipOrder?(input: ShipOrderInput): Promise<OrderActionResult>
  /** Self-ship: tell the marketplace it was delivered. Absent = portal only. */
  markDelivered?(input: DeliverOrderInput): Promise<OrderActionResult>
  /** Easy Ship pickup windows for an order (Amazon). */
  pickupSlots?(externalOrderId: string, packet?: Partial<PacketDimensions>): Promise<PickupSlot[]>
  document(kind: DocumentKind, externalOrderId: string, ref?: string): Promise<MarketplaceDocument>
  createManifest?(packetIds: string[]): Promise<{ manifestId: string; document?: MarketplaceDocument }>
  submitListings?(rows: ListingRow[]): Promise<{ taskId: string }>
  listingTask?(taskId: string): Promise<ListingTaskResult>
  /** Takes listings off sale, where the marketplace has a switch for it (Flipkart); stock 0 alone does it elsewhere. */
  deactivateListings?(skus: string[]): Promise<InventoryResult[]>
  /** Marketplaces that take the filled category sheet itself rather than rows. */
  submitSheet?(file: { name: string; data: Buffer }): Promise<{ taskId: string }>
  returnAction?(input: ReturnActionInput): Promise<{ ok: boolean; message?: string; raw?: unknown }>
  settlements?(range: { from: string; to: string }): Promise<SettlementRow[]>
  /** Verifies a push by the marketplace's own signature (Flipkart) instead of the push token we issue. */
  verifyPush?(input: { headers: Headers; url: string; method: string }): boolean
  /** Orders fetched by polling (Flipkart), recorded like pushes; for marketplaces whose push needs separate enrolment. */
  pollOrders?(since: Date): Promise<PushEvent[]>
  /** Sends our B2B invoice for a purchase order (AJIO), where the marketplace wants it uploaded. */
  uploadInvoice?(input: InvoiceUpload): Promise<{ ok: boolean; message?: string }>
}

export interface InvoiceUpload {
  externalOrderId: string
  poNumber: string
  invoiceNumber: string
  invoiceDate: string
  amount: number
  pdf?: Buffer
}

/** The marketplace is still preparing the document; `ref` resumes it on the next try. */
export class DocumentPendingError extends Error {
  constructor(readonly ref: string, message = 'The marketplace is still preparing this document; try again in a minute.') {
    super(message)
    this.name = 'DocumentPendingError'
  }
}

/** The adapter can't handle this yet (a push its field mapping doesn't recognise, or an API it lacks).
 * Pushed events that hit this are kept and parked, not failed, until the mapping is corrected. */
export class AdapterUnavailableError extends Error {
  constructor(
    readonly channel: OrderChannel,
    message = `The ${CHANNEL_LABEL[channel]} API is not available until the partner API docs arrive. Use mock mode until then.`
  ) {
    super(message)
    this.name = 'AdapterUnavailableError'
  }
}

/** A stable event key from its identifying parts (used when the marketplace sends no event id). */
export function eventKey(...parts: (string | number | null | undefined)[]): string {
  return createHash('sha256').update(parts.map(p => String(p ?? '')).join('\u001f')).digest('hex').slice(0, 40)
}
