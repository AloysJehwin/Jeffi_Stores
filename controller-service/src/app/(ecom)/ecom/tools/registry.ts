// The free tools: URL slug, translation key and card icon name. Order is the hub order.
export const TOOLS = [
  { slug: 'gst-calculator', key: 'gst' },
  { slug: 'gst-invoice-generator', key: 'invoice' },
  { slug: 'profit-margin-calculator', key: 'margin' },
  { slug: 'upi-qr-code-generator', key: 'qr' },
  { slug: 'store-policy-generator', key: 'policy' },
] as const

export type ToolKey = (typeof TOOLS)[number]['key']
