import { BadgeCheck, Building2, ClipboardList, FileSpreadsheet, FileText, FolderTree, Inbox, MessageSquareQuote, Package, PackageCheck, Receipt, RefreshCw, Repeat, ShoppingBag, Star, Tags, TicketPercent, Truck, Undo2, User, type LucideIcon } from 'lucide-react'
import { DEFAULT_CURRENCY, DEFAULT_LOCALE, currencyDigits, currencySymbol, numberTagFor } from '@jeffi/i18n'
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
  pickup: { label: 'Pickup', plural: 'Pickups', icon: PackageCheck },
  rfq: { label: 'RFQ', plural: 'RFQs', icon: MessageSquareQuote },
  enquiry: { label: 'Enquiry', plural: 'Enquiries', icon: Inbox },
  coupon: { label: 'Coupon', plural: 'Coupons', icon: TicketPercent },
  review: { label: 'Review', plural: 'Reviews', icon: Star },
  subscription: { label: 'Subscription', plural: 'Subscriptions', icon: Repeat },
  brand: { label: 'Brand', plural: 'Brands', icon: BadgeCheck },
  category: { label: 'Category', plural: 'Categories', icon: FolderTree },
}

export const recordKey = (r: { kind: string; id: string }) => `${r.kind}:${r.id}`
/** A record's amount: the currency's sign, then up to its decimals; a sign that ends in a letter gets a space. */
export function amountText(n: number, currency: string = DEFAULT_CURRENCY): string {
  const sign = currencySymbol(currency)
  const amount = n.toLocaleString(numberTagFor(currency, DEFAULT_LOCALE), { maximumFractionDigits: currencyDigits(currency) })
  return /\p{L}$/u.test(sign) ? `${sign} ${amount}` : sign + amount
}
/** India's, where no store currency is at hand. */
export const rupees = (n: number) => amountText(n)
