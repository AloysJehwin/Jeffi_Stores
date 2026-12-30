export type PackStatus = 'packing' | 'on_hold' | 'packed' | 'labelled' | 'awaiting_pickup' | 'handed_over' | 'cancelled'
export type HoldReason = 'short' | 'damaged' | 'wrong_item' | 'address' | 'other'
export const HOLD_REASONS: readonly HoldReason[] = ['short', 'damaged', 'wrong_item', 'address', 'other']
export type PackEventKind =
  | 'scan' | 'pack' | 'short' | 'damaged' | 'unpack' | 'wrong_item' | 'box' | 'weight' | 'photo'
  | 'hold' | 'release' | 'seal' | 'label' | 'book' | 'pickup' | 'handover' | 'note'
/** Events the packer can take back; the rest are the record of what happened. */
export const UNDOABLE_KINDS: readonly PackEventKind[] = ['pack', 'short', 'damaged', 'unpack', 'wrong_item', 'note']
export type PhotoKind = 'proof' | 'sealed' | 'damage' | 'label'
export type DispatchStage = 'packed' | 'labelled' | 'awaiting_pickup' | 'handed_over'

export class PackingError extends Error {
  constructor(message: string, public status = 400, public extra?: Record<string, unknown>) {
    super(message)
  }
}

export interface PackItem {
  id: string
  productId: string | null
  variantId: string | null
  name: string
  sku: string | null
  variantName: string | null
  imageUrl: string | null
  qty: number
  serialized: boolean
  batchTracked: boolean
  bins: string[]
  lengthCm: number | null
  breadthCm: number | null
  heightCm: number | null
  weightGrams: number | null
  /** Package type code, same precedence as shipping (line, sub-variant, variant, product). */
  packageType?: string | null
  /** Selling unit of the line ("pc", "set", "m") and how many pieces one holds. */
  unit?: string | null
  unitFactor?: number | null
  /** The line's sellable unit has no barcode yet (a scan of an unknown pack can be saved to it). */
  gtinFree?: boolean
}

export interface PackEventRow {
  id: string
  kind: PackEventKind
  orderItemId: string | null
  code: string | null
  quantity: number
  payload: Record<string, any> | null
  adminId: string | null
  undoneAt: string | null
  createdAt: string
}

export interface TallyLine {
  itemId: string
  qty: number
  packed: number
  short: number
  damaged: number
  remaining: number
  done: boolean
}
export interface Tally {
  lines: TallyLine[]
  packed: number
  total: number
  short: number
  damaged: number
  complete: boolean
}

export interface PackageRow {
  id: string
  packageNo: number
  boxId: string | null
  lengthCm: number | null
  breadthCm: number | null
  heightCm: number | null
  weightGrams: number | null
  awbNumber: string | null
  provider: string | null
  items: { orderItemId: string; qty: number }[]
  sealedAt: string | null
  labelPrintedAt: string | null
}

export const PACK_KINDS = ['box', 'poly', 'tube', 'case', 'envelope', 'other'] as const
export type PackKind = (typeof PACK_KINDS)[number]

export interface PackBox {
  id: string
  name: string
  kind: PackKind
  code: string | null
  barcode: string | null
  lengthCm: number
  breadthCm: number
  heightCm: number
  tareGrams: number
  maxWeightGrams: number | null
  cost: number | null
  isActive: boolean
  sortOrder: number
  /** Products, variants and sub-variants whose package type is this code (list only). */
  productCount?: number
}

export interface PackingSettings {
  requireSealedPhoto: boolean
  requireWeight: boolean
  requireBox: boolean
  scanEachUnit: boolean
  autoBookOnSeal: boolean
  autoPrintLabel: boolean
  weightTolerancePct: number
}

export interface PackPhoto {
  id: string
  packageId: string | null
  kind: PhotoKind
  url: string
  takenByName: string | null
  awbNumber: string | null
  weightGrams: number | null
  createdAt: string
}

export interface SessionRow {
  id: string
  orderId: string
  warehouseId: string | null
  packerId: string | null
  status: PackStatus
  holdReason: HoldReason | null
  holdNote: string | null
  taskId: string | null
  startedAt: string
  packedAt: string | null
  labelledAt: string | null
  awaitingPickupAt: string | null
  handedOverAt: string | null
}

export interface SealProblem {
  code: 'incomplete' | 'noBox' | 'noWeight' | 'noPhoto' | 'unassigned' | 'weightOff' | 'noPackage'
  /** Warnings are shown but do not stop the seal. */
  severity: 'block' | 'warn'
}
