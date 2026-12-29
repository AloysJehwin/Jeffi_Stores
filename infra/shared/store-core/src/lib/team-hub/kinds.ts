import type { FilterField } from '@jeffi/list-filters/client'
import { INVOICE_FIELDS, INVOICE_SEARCH, PO_FIELDS, PO_SEARCH, QUOTATION_FIELDS, QUOTATION_SEARCH } from '@jeffi/list-filters/fields'
import { BRAND_FIELDS, BRAND_SEARCH } from '@/lib/filters/fields/brands'
import { RFQ_FIELDS, RFQ_SEARCH } from '@/lib/filters/fields/business-rfqs'
import { CASH_SALE_FIELDS, CASH_SALE_SEARCH } from '@/lib/filters/fields/cash-sale'
import { CATEGORY_FIELDS, CATEGORY_SEARCH } from '@/lib/filters/fields/categories'
import { COUPON_FIELDS, COUPON_SEARCH } from '@/lib/filters/fields/coupons'
import { CUSTOMER_FIELDS, CUSTOMER_SEARCH } from '@/lib/filters/fields/customers'
import { ENQUIRY_FIELDS, ENQUIRY_SEARCH } from '@/lib/filters/fields/enquiries'
import { ORDER_FIELDS, ORDER_SEARCH } from '@/lib/filters/fields/orders'
import { PICKUP_FIELDS, PICKUP_SEARCH } from '@/lib/filters/fields/pickups'
import { PRODUCT_SEARCH } from '@/lib/filters/fields/products'
import { REPLACEMENT_FIELDS, REQUEST_SEARCH, RETURN_FIELDS } from '@/lib/filters/fields/returns'
import { REVIEW_FIELDS, REVIEW_SEARCH } from '@/lib/filters/fields/reviews'
import { SUBSCRIPTION_FIELDS, SUBSCRIPTION_SEARCH } from '@/lib/filters/fields/subscriptions'
import { SUPPLIER_FIELDS, SUPPLIER_SEARCH } from '@/lib/filters/fields/suppliers'
import { TASK_FIELDS, TASK_SEARCH } from '@/lib/filters/fields/tasks'
import type { RecordKind } from './types'

// Client-safe: which scope reads each shareable kind, and the list page whose filters the share popup reuses.

export const KIND_SCOPE: Record<RecordKind, string> = {
  order: 'orders:read',
  invoice: 'invoices:read',
  quotation: 'quotations:read',
  cash_sale: 'invoices:read',
  product: 'products:read',
  variant: 'products:read',
  customer: 'customers:read',
  purchase_order: 'inventory:read',
  supplier: 'inventory:read',
  return: 'returns:read',
  replacement: 'replacements:read',
  shipment: 'orders:read',
  task: 'tasks:read',
  pickup: 'warehouses:read',
  rfq: 'business_rfqs:read',
  enquiry: 'enquiries:read',
  coupon: 'coupons:read',
  review: 'reviews:read',
  subscription: 'subscriptions:read',
  brand: 'brands:read',
  category: 'categories:read',
}

export interface KindFilters {
  /** Filter registry key (lib/filters/registry): value help is /api/admin/filters/<entity>/values. */
  entity: string
  /** The list page's own fields. Empty when they come from `fieldsUrl`. */
  fields: FilterField[]
  /** Fields built per store (products: its categories, brands and spec keys). */
  fieldsUrl?: string
  /** The list's search box; `param` is the query param it sets. */
  search: { placeholder: string; param: string }
}

/** Every kind the share popup lists, in tab order. Variants are shared from a product's card, not listed. */
export const BROWSE_KINDS = [
  'order',
  'invoice',
  'quotation',
  'cash_sale',
  'product',
  'customer',
  'shipment',
  'pickup',
  'return',
  'replacement',
  'purchase_order',
  'supplier',
  'rfq',
  'enquiry',
  'task',
  'coupon',
  'subscription',
  'review',
  'brand',
  'category',
] as const satisfies readonly RecordKind[]

export type BrowseKind = (typeof BROWSE_KINDS)[number]

export const KIND_FILTERS: Record<BrowseKind, KindFilters> = {
  order: { entity: 'orders', fields: ORDER_FIELDS, search: ORDER_SEARCH },
  invoice: { entity: 'invoices', fields: INVOICE_FIELDS, search: INVOICE_SEARCH },
  quotation: { entity: 'quotations', fields: QUOTATION_FIELDS, search: QUOTATION_SEARCH },
  cash_sale: { entity: 'cash_sale', fields: CASH_SALE_FIELDS, search: CASH_SALE_SEARCH },
  product: { entity: 'products', fields: [], fieldsUrl: '/api/admin/filters/products/fields', search: PRODUCT_SEARCH },
  customer: { entity: 'customers', fields: CUSTOMER_FIELDS, search: CUSTOMER_SEARCH },
  // Orders that have an AWB, under the orders list's filters.
  shipment: { entity: 'orders', fields: ORDER_FIELDS, search: ORDER_SEARCH },
  pickup: { entity: 'pickups', fields: PICKUP_FIELDS, search: PICKUP_SEARCH },
  return: { entity: 'returns', fields: RETURN_FIELDS, search: REQUEST_SEARCH },
  replacement: { entity: 'replacements', fields: REPLACEMENT_FIELDS, search: REQUEST_SEARCH },
  purchase_order: { entity: 'purchase-orders', fields: PO_FIELDS, search: PO_SEARCH },
  supplier: { entity: 'suppliers', fields: SUPPLIER_FIELDS, search: SUPPLIER_SEARCH },
  rfq: { entity: 'business_rfqs', fields: RFQ_FIELDS, search: RFQ_SEARCH },
  enquiry: { entity: 'enquiries', fields: ENQUIRY_FIELDS, search: ENQUIRY_SEARCH },
  task: { entity: 'tasks', fields: TASK_FIELDS, search: TASK_SEARCH },
  coupon: { entity: 'coupons', fields: COUPON_FIELDS, search: COUPON_SEARCH },
  subscription: { entity: 'subscriptions', fields: SUBSCRIPTION_FIELDS, search: SUBSCRIPTION_SEARCH },
  review: { entity: 'reviews', fields: REVIEW_FIELDS, search: REVIEW_SEARCH },
  brand: { entity: 'brands', fields: BRAND_FIELDS, search: BRAND_SEARCH },
  category: { entity: 'categories', fields: CATEGORY_FIELDS, search: CATEGORY_SEARCH },
}

export const isBrowseKind = (v: unknown): v is BrowseKind => typeof v === 'string' && Object.prototype.hasOwnProperty.call(KIND_FILTERS, v)
