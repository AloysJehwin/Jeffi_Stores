// Client-safe contract between the marketplace fulfilment API (lib/marketplace, admin routes under
// /api/admin/orders/[id]/marketplace and /api/admin/orders/marketplace) and the admin Orders UI. No server imports.

import type { Logistics, MarketStatus, OrderChannel, StockState } from './types'

export type FulfilmentAction = 'accept' | 'reject' | 'pack' | 'ready_to_dispatch' | 'ship' | 'mark_delivered'

export const FULFILMENT_ACTIONS: readonly FulfilmentAction[] = ['accept', 'reject', 'pack', 'ready_to_dispatch', 'ship', 'mark_delivered']

/** What an action needs from the admin before it can run. */
export type ActionNeed = 'reason' | 'packet' | 'tracking' | 'pickupSlot'

export interface ActionSpec {
  action: FulfilmentAction
  label: string
  needs: ActionNeed[]
  /** No API for this step on this channel/mode: the admin does it on the marketplace portal and records it here. */
  manualOnly?: boolean
  hint?: string
}

export type DocumentKind = 'label' | 'invoice' | 'manifest'

export interface PacketDimensions {
  weightGrams: number
  lengthCm: number
  breadthCm: number
  heightCm: number
}

export interface TrackingInput {
  courier: string
  trackingNumber: string
  trackingUrl?: string
  /** ISO date-time; defaults to now. */
  shipDate?: string
}

export interface PickupSlot {
  id: string
  start: string
  end: string
}

export interface MarketplaceShipmentView {
  packetId: string | null
  trackingNumber: string | null
  courier: string | null
  trackingUrl: string | null
  manifestId: string | null
  pickupAt: string | null
  dispatchedAt: string | null
  deliveredAt: string | null
}

export interface MarketplaceReturnView {
  id: string
  externalReturnId: string
  type: string | null
  status: string
  reason: string | null
  refundAmount: string | null
  restocked: boolean
}

export interface MarketplaceEventView {
  receivedAt: string
  type: string | null
  status: string | null
  lastError: string | null
}

/** GET /api/admin/orders/[id]/marketplace — [id] is our orders.id. 404 when the order is not a marketplace order. */
export interface MarketplaceOrderDetail {
  marketplaceOrderId: string
  channel: OrderChannel
  externalOrderId: string
  status: MarketStatus
  rawStatus: string | null
  logistics: Logistics
  mode: 'live' | 'sandbox' | 'mock'
  placedAt: string | null
  acceptBy: string | null
  dispatchBy: string | null
  stockState: StockState | string
  stockNote: string | null
  buyerCancelRequested: boolean
  /** Actions valid from the current status, in display order. Empty when nothing can be done here. */
  actions: ActionSpec[]
  documents: { kind: DocumentKind; available: boolean; hint?: string }[]
  shipment: MarketplaceShipmentView | null
  returns: MarketplaceReturnView[]
  recentEvents: MarketplaceEventView[]
  /** Deep link to the order on the marketplace's seller portal, when known. */
  portalUrl: string | null
}

/** POST /api/admin/orders/[id]/marketplace/action, and per row in /api/admin/orders/marketplace/orders/action. */
export interface ActionRequest {
  action: FulfilmentAction
  reason?: string
  packet?: PacketDimensions
  tracking?: TrackingInput
  pickupSlotId?: string
  /** Record a step already done on the marketplace portal without calling its API. */
  manual?: boolean
}

export type ActionResponse =
  | { ok: true; status?: MarketStatus; message?: string; shipment?: MarketplaceShipmentView | null }
  | { error: string }

/** POST /api/admin/orders/marketplace/orders/action body: one action over many queue rows (marketplace_orders.id). */
export interface BulkActionRequest extends ActionRequest {
  ids: string[]
}

export interface BulkActionResponse {
  results: { id: string; ok: boolean; status?: MarketStatus; error?: string }[]
}

/** Queue buckets shown in the admin Orders → Marketplace tab and each channel console. */
export type QueueBucket = 'new' | 'to_pack' | 'rtd' | 'shipped' | 'closed'

/** GET /api/admin/orders/marketplace/console?view=orders&bucket=&q=&channel=all|<channel> adds per-channel counts. */
export type ChannelCounts = Partial<Record<OrderChannel, Partial<Record<QueueBucket, number>>>>
