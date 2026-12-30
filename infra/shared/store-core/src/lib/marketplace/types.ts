// Shared shapes for the marketplace integrations. Adapters turn each marketplace's payloads into these; everything
// downstream (upsert, stock, pages) only sees the normalised form. Which channels exist: channels.ts.
import { marketplaceSpecs, salesChannels, type MarketplaceChannelId, type SalesChannelId } from './channels'

export type MarketplaceChannel = MarketplaceChannelId
export type MarketplaceMode = 'live' | 'sandbox' | 'mock'

export const MARKETPLACE_CHANNELS: readonly MarketplaceChannel[] = marketplaceSpecs().map(c => c.id as MarketplaceChannel)

export const isMarketplaceChannel = (s: unknown): s is MarketplaceChannel => marketplaceSpecs().some(c => c.id === s)

/** Channels whose orders run through this pipeline. Amazon joins for orders and fulfilment only; listings, stock,
 *  ads and settlements stay on MarketplaceChannel and lib/amazon. */
export type OrderChannel = SalesChannelId

// Amazon and Flipkart lead, as the order screens have always listed them.
export const ORDER_CHANNELS: readonly OrderChannel[] = [
  'amazon',
  'flipkart',
  ...salesChannels()
    .map(c => c.id as OrderChannel)
    .filter(c => c !== 'amazon' && c !== 'flipkart'),
]

export const isOrderChannel = (s: unknown): s is OrderChannel => salesChannels().some(c => c.id === s)

export const CHANNEL_LABEL = Object.fromEntries(salesChannels().map(c => [c.id, c.name])) as Record<OrderChannel, string>

/** Order number prefix on our orders (AMZ-…, MYN-…, AJI-…, FKT-…). */
export const ORDER_PREFIX = Object.fromEntries(salesChannels().map(c => [c.id, c.orderPrefix])) as Record<OrderChannel, string>

/** Who carries the parcel: the marketplace's courier (Easy Ship, E-kart), our own courier, or Amazon's warehouse. */
export type Logistics = 'marketplace' | 'self' | 'fba'

export const MARKET_STATUSES = [
  'created',
  'accepted',
  'packed',
  'ready_to_dispatch',
  'shipped',
  'delivered',
  'cancelled',
  'rejected',
  'returned',
] as const
export type MarketStatus = (typeof MARKET_STATUSES)[number]

/** Progress order; an event below the order's current rank is stale. Terminal states rank highest. */
export const STATUS_RANK: Record<MarketStatus, number> = {
  created: 10,
  accepted: 20,
  packed: 30,
  ready_to_dispatch: 40,
  shipped: 50,
  delivered: 60,
  cancelled: 90,
  rejected: 90,
  returned: 100,
}

export const isMarketStatus = (s: unknown): s is MarketStatus => typeof s === 'string' && (MARKET_STATUSES as readonly string[]).includes(s)

export type StockState = 'none' | 'deducted' | 'restored' | 'short' | 'unmatched'
export type StockAction = 'deduct' | 'restore' | 'none'

export interface ShipmentInfo {
  packetId?: string | null
  trackingNumber?: string | null
  courier?: string | null
  trackingUrl?: string | null
  manifestId?: string | null
  lineIds?: string[]
  /** Easy Ship pickup window. */
  pickupSlotStart?: string | null
  pickupSlotEnd?: string | null
  /** When the marketplace accepted our tracking (Amazon confirmShipment). */
  shipConfirmedAt?: string | null
  /** Why the last confirmation failed; cleared when it succeeds. */
  confirmError?: string | null
  /** Amazon report/document reference for the label. */
  docReportRef?: string | null
  /** Overrides the event time as dispatched/delivered time. */
  dispatchedAt?: string | null
  deliveredAt?: string | null
}

export interface NormalizedLine {
  /** The marketplace's line (or unit) id. */
  lineId: string
  sku: string
  styleId?: string | null
  title?: string | null
  size?: string | null
  colour?: string | null
  quantity: number
  /** Selling price per unit, tax included. */
  unitPrice: number
  /** Tax per unit, when the marketplace sends it. */
  unitTax?: number | null
  mrp?: number | null
  status?: MarketStatus | null
}

export interface NormalizedOrder {
  channel: OrderChannel
  /** Who carries the parcel; omitted keeps what the order has (default 'marketplace'). */
  logistics?: Logistics | null
  /** The buyer asked to cancel (Amazon); the seller decides. */
  buyerCancelRequested?: boolean | null
  externalOrderId: string
  /** The order's other number (JioMart's own beside Konnect's id): either finds the order. */
  altOrderId?: string | null
  /** Orders placed before this time are updated, never written anew (the way of connecting changed then). */
  noCreateBefore?: string | null
  status: MarketStatus
  rawStatus?: string | null
  /** When the marketplace says this status happened; drives the stale-event guard. */
  eventAt?: string | null
  placedAt?: string | null
  acceptBy?: string | null
  dispatchBy?: string | null
  currency?: string | null
  total?: number | null
  shipping?: { city?: string | null; state?: string | null; postalCode?: string | null; country?: string | null } | null
  /** The marketplace's own invoice number (Myntra). */
  invoiceRef?: string | null
  /** AJIO's B2B purchase order, raised when the order is packed. */
  po?: { number: string; date?: string | null; amount?: number | null; buyerGstin?: string | null; buyerName?: string | null } | null
  shipment?: ShipmentInfo | null
  /** A customer return or RTO this event reports. */
  returnInfo?: ReturnInfo | null
  /** Money given back after the goods left: what happened, in words, for the credit-note notice. */
  creditNote?: string | null
  lines: NormalizedLine[]
  raw?: unknown
}

export const RETURN_STATUSES = ['initiated', 'in_transit', 'received', 'qc_passed', 'qc_failed', 'closed', 'cancelled'] as const
export type ReturnStatus = (typeof RETURN_STATUSES)[number]

export interface ReturnInfo {
  externalReturnId: string
  type?: 'customer' | 'rto' | null
  status?: ReturnStatus | null
  reason?: string | null
  lineIds?: string[]
  /** Pieces that came back per line, when fewer than the line holds may come back. */
  pieces?: Record<string, number> | null
  refundAmount?: number | null
  trackingNumber?: string | null
}
