// The free tools: URL slug, translation key and card icon name. Order is the hub order.
export const TOOLS = [
  { slug: 'gst-calculator', key: 'gst' },
  { slug: 'gst-invoice-generator', key: 'invoice' },
  { slug: 'profit-margin-calculator', key: 'margin' },
  { slug: 'upi-qr-code-generator', key: 'qr' },
  { slug: 'store-policy-generator', key: 'policy' },
] as const

export type ToolKey = (typeof TOOLS)[number]['key']

// Built for Indian rules (GST, UPI). Visitors outside India see an India badge on them and no menu entries for them;
// the pages and links stay as they are.
export const INDIA_TOOLS: ReadonlySet<ToolKey> = new Set<ToolKey>(['gst', 'invoice', 'qr'])
export const isIndiaTool = (key: ToolKey): boolean => INDIA_TOOLS.has(key)
/** Hides a menu entry from visitors outside India (ecom.css), CSS only. */
export const INDIA_ONLY = 'ecom-india-only'

// The tools that fit an app page's subject, for its "Related free tools" links.
export const APP_TOOLS: Record<string, ToolKey[]> = {
  gst: ['gst', 'invoice'],
  invoices: ['invoice', 'gst'],
  'cash-sale': ['invoice', 'qr'],
  quotations: ['gst', 'margin'],
  payments: ['qr'],
  financial: ['margin', 'gst'],
  'b2b-pricing': ['margin', 'gst'],
  coupons: ['margin'],
  offers: ['margin'],
  returns: ['policy'],
  'site-builder': ['policy'],
}

export const toolsForApp = (appSlug: string) => (APP_TOOLS[appSlug] ?? []).map(k => TOOLS.find(t => t.key === k)!)
