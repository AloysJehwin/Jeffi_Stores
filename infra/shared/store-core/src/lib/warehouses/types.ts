// Shapes shared by the warehouse libs, routes and screens. Pure: safe to import from clients.

export type ProviderId = 'delhivery' | 'shiprocket'
export const PROVIDERS: ProviderId[] = ['delhivery', 'shiprocket']
export type SyncStatus = 'pending' | 'synced' | 'failed' | 'deactivated'

export interface ProviderLocation {
  id: string
  warehouse_id: string
  provider: ProviderId
  remote_name: string | null
  remote_id: string | null
  status: SyncStatus
  last_error: string | null
  attempts: number
  synced_at: string | null
}

export interface Warehouse {
  id: string
  name: string
  code: string
  address: string | null
  address_line2: string | null
  contact_name: string | null
  phone: string | null
  email: string | null
  city: string | null
  state: string | null
  pincode: string | null
  country: string | null
  gstin: string | null
  is_default: boolean
  is_active: boolean
  opens_at: string | null
  closes_at: string | null
  cutoff_time: string | null
  working_days: number[] | null
  created_at: string
  updated_at: string
}

export interface WarehouseRow extends Warehouse {
  providers: ProviderLocation[]
  product_count: number
  open_order_count: number
  /** Shelf locations other than the warehouse's own open shelf. */
  bin_count: number
  /** Bins or stock exist, so printed labels carry the code: it can no longer change. */
  code_locked: boolean
}

export type RoutingStrategy = 'majority' | 'default'
export type TieBreaker = 'stock' | 'pincode' | 'default'

export interface RoutingSettings {
  autoAssign: boolean
  strategy: RoutingStrategy
  tieBreakers: TieBreaker[]
  fallbackToDefault: boolean
  allowSplit: boolean
  reassignOnHold?: boolean
}

export const DEFAULT_ROUTING: RoutingSettings = {
  autoAssign: false,
  strategy: 'majority',
  tieBreakers: ['stock', 'pincode', 'default'],
  fallbackToDefault: true,
  allowSplit: true,
}

/** Orders still to ship: no AWB and not finished or returned. */
export const OPEN_ORDER_SQL = `o.awb_number IS NULL AND o.status NOT IN ('shipped','delivered','granted','cancelled','returned','return_requested','return_approved','return_received','return_rejected')`

export interface RoutingLine {
  orderItemId: string
  productId: string
  variantId: string | null
  subVariantId: string | null
  quantity: number
}

export interface RoutingCandidate {
  id: string
  isDefault: boolean
  pincode: string | null
  /** Which warehouse holds which grain: product_warehouses rows. */
  holds: { productId: string; variantId: string | null; subVariantId: string | null; stock: number | null }[]
}

export interface RoutingResult {
  warehouseId: string | null
  lines: number
  total: number
  perWarehouse: { warehouseId: string; lines: number }[]
  perItem: { orderItemId: string; warehouseIds: string[] }[]
}
