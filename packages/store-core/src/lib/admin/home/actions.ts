// The dashboard's quick-action tiles, shared with Home's shortcut row.

// `icon` is a NAV_ICONS key shared with the sidebar; `scope` gates each tile like the sidebar does.
export type QuickAction = { id: string; icon: string; path: string; scope: string; primary?: boolean; indiaOnly?: boolean }

export const QUICK_ACTIONS: QuickAction[] = [
  { id: 'newProduct', path: '/admin/products/add', icon: 'Products', scope: 'products:write', primary: true },
  { id: 'cashSale', path: '/admin/cash-sale', icon: 'Cash Sale', scope: 'invoices:write' },
  { id: 'quotation', path: '/admin/quotations', icon: 'Quotations', scope: 'quotations:read' },
  { id: 'newPo', path: '/admin/purchase-orders/new', icon: 'Inventory', scope: 'inventory:write' },
  { id: 'orders', path: '/admin/orders', icon: 'Orders', scope: 'orders:read' },
  { id: 'packingSlips', path: '/admin/packing-slips', icon: 'Packing Slips', scope: 'packing_slips:read' },
  { id: 'returns', path: '/admin/returns', icon: 'Returns', scope: 'orders:read' },
  { id: 'gst', path: '/admin/gst', icon: 'GST Compliance', scope: 'gst:read', indiaOnly: true },
]

export const MORE_ACTIONS: QuickAction[] = [
  { id: 'labels', path: '/admin/labels', icon: 'Labels', scope: 'labels:read' },
  { id: 'inventory', path: '/admin/inventory', icon: 'Inventory', scope: 'inventory:read' },
  { id: 'coupons', path: '/admin/coupons/add', icon: 'Coupons', scope: 'coupons:write' },
  { id: 'campaign', path: '/admin/campaigns/new', icon: 'Campaigns', scope: 'mailer:write' },
  { id: 'financial', path: '/admin/financial', icon: 'Financial', scope: 'financial:read' },
  { id: 'customers', path: '/admin/customers', icon: 'Customers', scope: 'customers:read' },
  { id: 'crm', path: '/admin/crm', icon: 'CRM', scope: 'customers:read' },
  { id: 'reviews', path: '/admin/reviews', icon: 'Reviews', scope: 'reviews:read' },
  { id: 'aiAgent', path: '/admin/agent', icon: 'AI Agent', scope: 'agent:read' },
  { id: 'traffic', path: '/admin/traffic', icon: 'Traffic', scope: 'dashboard:read' },
  { id: 'rfqs', path: '/admin/business/rfqs', icon: 'Business RFQs', scope: 'business_rfqs:read' },
  { id: 'enquiries', path: '/admin/enquiries', icon: 'Enquiries', scope: 'enquiries:read', indiaOnly: true },
  { id: 'delhivery', path: '/admin/delhivery', icon: 'Pickup Request', scope: 'orders:read', indiaOnly: true },
  { id: 'settings', path: '/admin/settings', icon: 'Settings', scope: 'settings:read' },
]

/** The tiles an admin may open; GST and Delhivery pickups only in an Indian store. */
export const openActions = (actions: QuickAction[], can: (scope: string) => boolean, india = true): QuickAction[] =>
  actions.filter(x => can(x.scope) && (india || !x.indiaOnly))

/** Up to `n` tiles the admin may open: the main row first, then the rest. */
export function jumpTargets(can: (scope: string) => boolean, n = 6, india = true): QuickAction[] {
  return openActions([...QUICK_ACTIONS, ...MORE_ACTIONS], can, india).slice(0, n)
}
