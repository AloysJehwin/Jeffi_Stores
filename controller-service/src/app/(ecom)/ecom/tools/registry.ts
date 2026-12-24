// The free tools: URL slug, translation key and card icon name. Order is the hub order.
export const TOOLS = [
  { slug: 'gst-calculator', key: 'gst' },
  { slug: 'gst-invoice-generator', key: 'invoice' },
  { slug: 'profit-margin-calculator', key: 'margin' },
  { slug: 'upi-qr-code-generator', key: 'qr' },
  { slug: 'store-policy-generator', key: 'policy' },
] as const

export type ToolKey = (typeof TOOLS)[number]['key']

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
