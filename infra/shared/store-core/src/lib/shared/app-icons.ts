import type { Metadata } from 'next'

// Each app's browser-tab icon: a text monogram as an inline SVG data URI, so no static file or route is needed.
// The storefront keeps the store's own favicon (RootLayout); these mark the panels and portals apart from it.
function monogram(text: string, bg: string, shape: 'tile' | 'circle' = 'tile'): string {
  const back = shape === 'circle' ? `<circle cx="32" cy="32" r="32" fill="${bg}"/>` : `<rect width="64" height="64" rx="14" fill="${bg}"/>`
  const size = text.length > 1 ? 28 : 36
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${back}` +
    `<text x="32" y="33" text-anchor="middle" dominant-baseline="central" font-family="-apple-system,'Segoe UI',Helvetica,Arial,sans-serif" font-size="${size}" font-weight="800" fill="#fff">${text}</text></svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

export const APP_ICONS = {
  admin: monogram('JA', '#1e293b'),
  business: monogram('JB', '#059669'),
  controller: monogram('JC', '#6366f1'),
  commerce: monogram('J', '#c46a46', 'circle'),
} as const

export type AppIcon = keyof typeof APP_ICONS

export const appIcons = (app: AppIcon): NonNullable<Metadata['icons']> => ({ icon: [{ url: APP_ICONS[app], type: 'image/svg+xml' }] })
