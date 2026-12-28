import type { ListColumn, ListColumnFormat } from '@jeffi/list-filters'

// Building blocks of the lists' extra columns (own columns). Keys double as the heading's word.

export const lc = (key: string, sql: string, format: ListColumnFormat = 'text', extra: Partial<ListColumn> = {}): ListColumn => ({ key, sql, format, ...extra })

const NAME = `COALESCE(NULLIF(btrim(concat_ws(' ', lcu.first_name, lcu.last_name)), ''), lcu.email)`
const ADMIN = (adminId: string) => `(SELECT ${NAME} FROM admins lca JOIN users lcu ON lcu.id = lca.user_id WHERE lca.id = ${adminId})`

/** The admin a column of the row names. */
export const byAdmin = (key: string, adminId: string): ListColumn => lc(key, ADMIN(adminId), 'person', { sort: false })

// The activity log (admin_audit_log) holds every change: rows of the audit trigger (table names, the
// acting admin or none for a customer or a job) and rows routes write (singular names).
const CHANGES = "('create', 'update', 'delete', 'activate', 'deactivate', 'feature', 'unfeature', 'inventory_adjust', 'price_change', 'approve', 'reject')"
const logged = (types: string[], id: string, cond: string, order: 'ASC' | 'DESC') =>
  ADMIN(`(SELECT lcl.admin_id FROM admin_audit_log lcl WHERE lcl.entity_type IN (${types.map(t => `'${t}'`).join(', ')})
     AND lcl.entity_id = (${id})::text AND ${cond} ORDER BY lcl.created_at ${order} LIMIT 1)`)

/** Who made the row: the admin of its first create entry; nothing when a customer or a job made it. */
export const createdBy = (types: string[], id: string): ListColumn => lc('created_by', logged(types, id, "lcl.action = 'create'", 'ASC'), 'person', { sort: false })

/** Who changed it last: the admin of the latest change in the log; nothing when that change was a customer's or a job's. */
export const changedBy = (types: string[], id: string): ListColumn => lc('changed_by', logged(types, id, `lcl.action IN ${CHANGES}`, 'DESC'), 'person', { sort: false })

/** Option values worded as the list's filter shows them. */
export const wordsOf = (options: { value: string; label: string }[]) => Object.fromEntries(options.map(o => [o.value, o.label]))

/** Export headings of the extra columns; the admin's language comes from admin.kit listTools.columns.label (en equals this, tested). */
export const COLUMN_TITLES: Record<string, string> = {
  created_at: 'Created',
  updated_at: 'Last changed',
  created_by: 'Created by',
  changed_by: 'Changed by',
  reviewed_at: 'Reviewed',
  reviewed_by: 'Reviewed by',
  payment_method: 'Payment method',
  shipment_status: 'Shipment status',
  city: 'City',
  state: 'State',
  pincode: 'Postal code',
  country: 'Country',
  email: 'Email',
  phone: 'Phone',
  company: 'Company',
  industry: 'Industry',
  units: 'Units',
  quantity: 'Quantity',
  discount: 'Discount',
  shipping: 'Shipping',
  tax: 'Tax',
  awb: 'Tracking number',
  shipped_at: 'Shipped',
  delivered_at: 'Delivered',
  buyer_tax_id: 'Buyer tax ID',
  supplier: 'Supplier',
  cost: 'Cost price',
  margin: 'Margin',
  tax_rate: 'Tax rate',
  last_order: 'Last order',
  spent: 'Spent',
  orders_count: 'Orders',
  products: 'Products',
  payable: 'Payable',
  valid_from: 'Valid from',
  max_discount: 'Max. discount',
  per_user_limit: 'Uses per customer',
  replied_at: 'Replied',
  subject: 'Subject',
  scheduled_at: 'Scheduled',
  sent_at: 'Sent',
  last_renewed_at: 'Last renewed',
  cancelled_at: 'Cancelled',
  payment_ref: 'Payment reference',
  note: 'Note',
  asin: 'ASIN',
  parent_sku: 'Parent SKU',
  price: 'Price',
  issues: 'Issues',
  synced_at: 'Synced',
}
