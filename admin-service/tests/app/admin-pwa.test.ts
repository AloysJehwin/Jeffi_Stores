import { describe, it, expect, vi, beforeEach } from 'vitest'

const { identity, fetchPublic } = vi.hoisted(() => ({ identity: vi.fn(), fetchPublic: vi.fn() }))
vi.mock('@/lib/catalog/site-controls', () => ({ getStoreIdentity: identity }))
vi.mock('@/lib/tenancy/get-host', () => ({ getHost: vi.fn(async () => 'admin-acme.jeffistores.in') }))
vi.mock('@/lib/shared/safe-fetch', () => ({ fetchPublic }))
// Rendering is lazy in the real one: an <img> that cannot be decoded fails when the bytes are read.
vi.mock('next/og', () => ({
  ImageResponse: class {
    constructor(private el: unknown) {}
    async arrayBuffer() {
      if (JSON.stringify(this.el).includes('"type":"img"')) throw new Error('cannot decode image')
      return new Uint8Array([137, 80, 78, 71]).buffer
    }
  },
}))

import { GET as manifestGET, dynamic as manifestDynamic } from '@admin/app/(admin)/admin/app.webmanifest/route'
import { GET as swGET } from '@admin/app/(admin)/admin/sw.js/route'
import { GET as iconGET } from '@admin/app/(admin)/admin/app-icon/[size]/route'
import OfflinePage from '@admin/app/(admin)/admin/offline/page'
import OpenPage from '@admin/app/(admin)/admin/open/page'
import { iconLetter, adminShortName } from '@/lib/admin/pwa'

const ctx = (size: string) => ({ params: Promise.resolve({ size }) })

beforeEach(() => {
  identity.mockReset()
  fetchPublic.mockReset()
  identity.mockResolvedValue({ name: 'Acme Hardware', logoUrl: '', faviconUrl: '' })
})

describe('GET /app.webmanifest', () => {
  it('is dynamic, per store', () => {
    expect(manifestDynamic).toBe('force-dynamic')
  })

  it('names the app after the store and keeps it inside the admin', async () => {
    const res = await manifestGET()
    expect(res.headers.get('content-type')).toContain('application/manifest+json')
    const m = await res.json()
    expect(m.name).toBe('Acme Hardware Admin')
    expect(m.short_name).toBe('Acme')
    expect(m).toMatchObject({ display: 'standalone', start_url: '/home?source=pwa', scope: '/', id: '/' })
    // A link launched into the app comes to the window already open.
    expect(m.launch_handler).toEqual({ client_mode: ['focus-existing', 'auto'] })
    expect(m.icons).toEqual([
      expect.objectContaining({ src: '/app-icon/192', sizes: '192x192', purpose: 'any' }),
      expect.objectContaining({ src: '/app-icon/512', sizes: '512x512', purpose: 'any' }),
      expect.objectContaining({ src: '/app-icon/maskable', sizes: '512x512', purpose: 'maskable' }),
    ])
    expect(m.shortcuts.map((s: { url: string }) => s.url)).toEqual(['/orders', '/products/add', '/cash-sale'])
    expect(m.shortcuts.map((s: { name: string }) => s.name)).toEqual(['Orders', 'Add product', 'Cash sale'])
  })

  it('falls back to a generic name for a store without one, and keeps short_name within 12', async () => {
    identity.mockResolvedValue({ name: '  ', logoUrl: '' })
    expect((await (await manifestGET()).json()).name).toBe('Store Admin')
    expect(adminShortName('Extraordinarilylongname Co')).toHaveLength(12)
  })
})

describe('GET /sw.js', () => {
  it('is a script the whole admin host may be controlled by, never cached by the browser', async () => {
    const res = await swGET()
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('javascript')
    expect(res.headers.get('service-worker-allowed')).toBe('/')
    expect(res.headers.get('cache-control')).toBe('no-cache')
  })

  it('caches only the offline page and leaves APIs and non-GET requests alone', async () => {
    const body = await (await swGET()).text()
    expect(body).not.toContain('/api/')
    expect(body).not.toContain('.put(')
    expect(body).toContain("cache.add(new Request(OFFLINE")
    expect(body).toContain("req.method !== 'GET'")
    expect(body).toContain('skipWaiting')
    expect(body).toContain('clients.claim')
    expect(body).toContain('caches.delete')
  })
})

describe('GET /app-icon/[size]', () => {
  it('draws a monogram when the store has no logo', async () => {
    for (const size of ['192', '512', 'maskable']) {
      const res = await iconGET(new Request('https://x'), ctx(size))
      expect(res.headers.get('content-type')).toBe('image/png')
      expect(res.headers.get('cache-control')).toContain('max-age=86400')
    }
    expect(iconLetter('acme')).toBe('A')
    expect(iconLetter('खुशी')).toBe('A')
  })

  it('still answers with a PNG when the logo URL is broken', async () => {
    identity.mockResolvedValue({ name: 'Acme', logoUrl: 'https://cdn.example.test/gone.png', faviconUrl: '' })
    fetchPublic.mockRejectedValue(new Error('404'))
    const res = await iconGET(new Request('https://x'), ctx('192'))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
  })

  it('still answers with a PNG when the logo downloads but cannot be drawn', async () => {
    identity.mockResolvedValue({ name: 'Acme', logoUrl: 'https://cdn.example.test/bad.png', faviconUrl: '' })
    fetchPublic.mockResolvedValue({ bytes: Buffer.from('not an image'), type: 'image/png' })
    const res = await iconGET(new Request('https://x'), ctx('512'))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
  })

  it('refuses a size it does not draw', async () => {
    expect((await iconGET(new Request('https://x'), ctx('64'))).status).toBe(404)
  })
})

describe('the offline page', () => {
  it('renders its message without a session or any data', async () => {
    const { render, screen, cleanup } = await import('@testing-library/react')
    render(await OfflinePage())
    expect(screen.getByText('You’re offline. Reconnect to keep working.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy()
    cleanup()
  })
})

describe('the hand-over page of links from mails', () => {
  it('hands its one target on, and nothing for a repeated or missing one', async () => {
    const page = (to?: string | string[]) => OpenPage({ searchParams: Promise.resolve(to === undefined ? {} : { to }) }) as Promise<{ props: { to: string | null } }>
    expect((await page('/orders/o1')).props.to).toBe('/orders/o1')
    expect((await page(['/a', '/b'])).props.to).toBeNull()
    expect((await page()).props.to).toBeNull()
  })
})
