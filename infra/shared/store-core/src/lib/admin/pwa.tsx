import type { MetadataRoute } from 'next'
import { getTranslations } from 'next-intl/server'
import { schemes, secondary, accent } from '@jeffi/design-tokens'
import { getStoreIdentity } from '@/lib/catalog/site-controls'
import { getHost } from '@/lib/tenancy/get-host'
import { ap } from '@/lib/shared/admin-path'

// Public URLs on an admin host (the panel is served at its root; middleware rewrites each to /admin<path>).
// Not /manifest.webmanifest: the ingress sends that one to the storefront on every host.
export const ADMIN_PWA_PATHS = {
  manifest: '/app.webmanifest',
  sw: '/sw.js',
  offline: '/offline',
  icon: (size: '192' | '512' | 'maskable') => `/app-icon/${size}`,
} as const

export const ADMIN_PWA_THEME = secondary[500]

export function adminShortName(name: string): string {
  return name.length > 12 ? name.split(/\s+/)[0].slice(0, 12) : name
}

export async function adminManifest(): Promise<MetadataRoute.Manifest> {
  const [identity, host, t] = await Promise.all([getStoreIdentity(), getHost(), getTranslations('admin.core')])
  const name = identity.name?.trim() || 'Store'
  const at = (path: string) => ap(path, host)
  return {
    id: at('/admin/'),
    name: t('pwa.appName', { name }),
    short_name: adminShortName(name),
    start_url: `${at('/admin/home')}?source=pwa`,
    scope: at('/admin/'),
    display: 'standalone',
    // A launch with a link (a captured link, a shortcut) comes to the window already open; AdminOpenHandoff shows it there.
    launch_handler: { client_mode: ['focus-existing', 'auto'] },
    theme_color: ADMIN_PWA_THEME,
    background_color: schemes.light.surface,
    icons: [
      { src: ADMIN_PWA_PATHS.icon('192'), sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: ADMIN_PWA_PATHS.icon('512'), sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: ADMIN_PWA_PATHS.icon('maskable'), sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: t('pwa.shortcuts.orders'), url: at('/admin/orders') },
      { name: t('pwa.shortcuts.addProduct'), url: at('/admin/products/add') },
      { name: t('pwa.shortcuts.cashSale'), url: at('/admin/cash-sale') },
    ],
  }
}

// The only thing it caches is the offline page. Navigations go to the network first; nothing else is intercepted,
// so admin HTML, API responses and customer data never reach a cache.
export function adminServiceWorkerSource(): string {
  return `const CACHE = 'jeffi-admin-shell-v1'
const OFFLINE = '${ADMIN_PWA_PATHS.offline}'

self.addEventListener('install', event => {
  self.skipWaiting()
  event.waitUntil(caches.open(CACHE).then(cache => cache.add(new Request(OFFLINE, { cache: 'reload' }))).catch(() => {}))
})

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', event => {
  const req = event.request
  if (req.method !== 'GET' || req.mode !== 'navigate') return
  event.respondWith(
    fetch(req).catch(() => caches.open(CACHE).then(cache => cache.match(OFFLINE)).then(res => res || Response.error()))
  )
})
`
}

const MARK_FONT = 'sans-serif'

/** The monogram letter: the first Latin letter or digit of the name (the built-in font has no Indic glyphs). */
export function iconLetter(name: string): string {
  return (name.match(/[A-Za-z0-9]/)?.[0] ?? 'A').toUpperCase()
}

async function logoDataUri(url: string): Promise<string | null> {
  if (!url) return null
  try {
    const { fetchPublic } = await import('@/lib/shared/safe-fetch')
    const { bytes, type } = await fetchPublic(url, 1_500_000)
    const mime = type.split(';')[0].trim().toLowerCase()
    if (!['image/png', 'image/jpeg', 'image/gif', 'image/svg+xml'].includes(mime)) return null
    return `data:${mime};base64,${bytes.toString('base64')}`
  } catch {
    return null
  }
}

export const ADMIN_ICON_SIZES = ['192', '512', 'maskable'] as const

/** A PNG for the store: its logo when one loads, else a monogram on the admin's brand colour. Always a valid image. */
export async function adminIconResponse(size: string): Promise<Response> {
  if (!(ADMIN_ICON_SIZES as readonly string[]).includes(size)) return new Response('Not found', { status: 404 })
  const { ImageResponse } = await import('next/og')
  const px = size === '192' ? 192 : 512
  // Maskable art keeps to the inner 80% circle; 'any' fills more of the tile.
  const box = Math.round(px * (size === 'maskable' ? 0.5 : 0.66))
  const identity = await getStoreIdentity().catch(() => null)
  const logo = await logoDataUri(identity?.logoUrl?.trim() || identity?.faviconUrl?.trim() || '')

  const render = async (src: string | null) => {
    /* eslint-disable @next/next/no-img-element */
    const res = new ImageResponse(
      (
        <div style={{ width: px, height: px, display: 'flex', alignItems: 'center', justifyContent: 'center', background: src ? '#ffffff' : ADMIN_PWA_THEME }}>
          {src ? (
            <img src={src} width={box} height={box} alt="" style={{ objectFit: 'contain' }} />
          ) : (
            <div style={{ display: 'flex', fontSize: Math.round(box * 1.05), fontWeight: 800, color: accent[500], fontFamily: MARK_FONT }}>
              {iconLetter(identity?.name?.trim() || '')}
            </div>
          )}
        </div>
      ),
      { width: px, height: px }
    )
    // Rendering is lazy: reading it here makes a bad image fail inside this try.
    return new Uint8Array(await res.arrayBuffer())
  }

  let png: Uint8Array
  try {
    png = await render(logo)
  } catch {
    png = await render(null)
  }
  return new Response(png as BodyInit, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=86400' } })
}
