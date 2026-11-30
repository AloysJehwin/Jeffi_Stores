// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// The share card of a site that is not live: only with a valid preview token on the site's own host; never cached.

const h = vi.hoisted(() => ({ checkShowcasePreviewToken: vi.fn(), getShowcaseById: vi.fn(), shareImage: vi.fn() }))
vi.mock('@/lib/showcase/preview-token', () => ({ checkShowcasePreviewToken: h.checkShowcasePreviewToken }))
vi.mock('@/lib/showcase/store', () => ({ getShowcaseById: h.getShowcaseById }))
vi.mock('@showcase/lib/site', () => ({ siteOrigin: async () => 'https://site-latte.jeffistores.in' }))
vi.mock('@showcase/lib/share-image', () => ({ shareImage: h.shareImage }))

import { GET } from '@showcase/app/preview/og.png/route'

const SITE = { id: 's-1', slug: 'latte', customDomain: null, status: 'draft', workspaceSuspended: false, updatedAt: '2026-11-24T10:00:00.000Z', business: { name: 'Latte' }, content: { services: [] } }
const get = (host: string, t = 'tok') => GET(new NextRequest(`https://${host}/preview/og.png?t=${t}`, { headers: { host } }))

describe('GET /preview/og.png', () => {
  beforeEach(() => {
    h.checkShowcasePreviewToken.mockResolvedValue({ state: 'valid', siteId: 's-1', jti: 'j', expiresAt: '2026-11-25T10:00:00.000Z' })
    h.getShowcaseById.mockResolvedValue(SITE)
    h.shareImage.mockReset().mockResolvedValue(new Response('png'))
  })

  it('draws a draft for a valid token on its host, uncached', async () => {
    const res = await get('site-latte.jeffistores.in')
    expect(res.status).toBe(200)
    expect(h.shareImage).toHaveBeenCalledWith(SITE, 'https://site-latte.jeffistores.in', 'no-store')
  })

  it('404s for a bad token, a run-out link, another host, or none', async () => {
    h.checkShowcasePreviewToken.mockResolvedValue({ state: 'invalid' })
    expect((await get('site-latte.jeffistores.in', 'bad')).status).toBe(404)
    h.checkShowcasePreviewToken.mockResolvedValue({ state: 'expired', siteId: 's-1', jti: 'j', expiresAt: '2026-11-01T00:00:00.000Z' })
    const gone = await get('site-latte.jeffistores.in')
    expect(gone.status).toBe(404)
    expect(gone.headers.get('cache-control')).toBe('no-store')
    h.checkShowcasePreviewToken.mockResolvedValue({ state: 'valid', siteId: 's-1', jti: 'j', expiresAt: '2026-11-25T10:00:00.000Z' })
    expect((await get('site-other.jeffistores.in')).status).toBe(404)
    expect(h.shareImage).not.toHaveBeenCalled()
  })
})
