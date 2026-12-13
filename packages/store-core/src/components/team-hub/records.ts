import { Building2, ClipboardList, FileSpreadsheet, FileText, Package, Receipt, RefreshCw, ShoppingBag, Tags, Truck, Undo2, User, type LucideIcon } from 'lucide-react'
import type { RecordKind } from '@/lib/team-hub/types'

export interface KindMeta {
  label: string
  plural: string
  icon: LucideIcon
}

export const KIND_META: Record<RecordKind, KindMeta> = {
  order: { label: 'Order', plural: 'Orders', icon: ShoppingBag },
  invoice: { label: 'Invoice', plural: 'Invoices', icon: Receipt },
  quotation: { label: 'Quotation', plural: 'Quotations', icon: FileSpreadsheet },
  cash_sale: { label: 'Cash sale', plural: 'Cash sales', icon: Receipt },
  product: { label: 'Product', plural: 'Products', icon: Package },
  variant: { label: 'Variant', plural: 'Variants', icon: Tags },
  customer: { label: 'Customer', plural: 'Customers', icon: User },
  purchase_order: { label: 'Purchase order', plural: 'Purchase orders', icon: FileText },
  supplier: { label: 'Supplier', plural: 'Suppliers', icon: Building2 },
  return: { label: 'Return', plural: 'Returns', icon: Undo2 },
  replacement: { label: 'Replacement', plural: 'Replacements', icon: RefreshCw },
  shipment: { label: 'Shipment', plural: 'Shipments', icon: Truck },
  task: { label: 'Task', plural: 'Tasks', icon: ClipboardList },
}

/** Kind chips of the share picker, in the order the spec lists them. */
export const PICKER_KINDS: RecordKind[] = ['order', 'invoice', 'quotation', 'cash_sale', 'product', 'customer', 'purchase_order', 'supplier', 'return', 'replacement', 'shipment', 'task']

export const recordKey = (r: { kind: string; id: string }) => `${r.kind}:${r.id}`
export const rupees = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
