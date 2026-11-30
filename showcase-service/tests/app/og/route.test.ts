// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

// The live site's share card: drawn for a live site on its host, 404 for a draft, a paused or suspended site, or an unknown host.

const h = vi.hoisted(() => ({ currentSite: vi.fn(), shareImage: vi.fn() }))
vi.mock('@showcase/lib/site', () => ({ currentSite: h.currentSite, siteOrigin: async () => 'https://site-latte.jeffistores.in' }))
vi.mock('@/lib/showcase/preview-token', () => ({ checkShowcasePreviewToken: vi.fn() }))
vi.mock('@/lib/showcase/store', () => ({ getShowcaseById: vi.fn() }))
vi.mock('@showcase/lib/share-image', () => ({ shareImage: h.shareImage }))

import { GET } from '@showcase/app/og.png/route'

const SITE = { id: 's-1', status: 'live', workspaceSuspended: false }

describe('GET /og.png', () => {
  beforeEach(() => {
    h.currentSite.mockResolvedValue(SITE)
    h.shareImage.mockReset().mockResolvedValue(new Response('png'))
  })

  it('draws the card for a live site, cached briefly', async () => {
    const res = await GET()
    expect(res.status).toBe(200)
    expect(h.shareImage).toHaveBeenCalledWith(SITE, 'https://site-latte.jeffistores.in', 'public, max-age=300, s-maxage=300')
  })

  it.each([{ status: 'draft' }, { status: 'paused' }, { workspaceSuspended: true }])('404s when the site is not served live (%o)', async over => {
    h.currentSite.mockResolvedValue({ ...SITE, ...over })
    expect((await GET()).status).toBe(404)
    expect(h.shareImage).not.toHaveBeenCalled()
  })

  it('404s for an unknown host', async () => {
    h.currentSite.mockResolvedValue(null)
    expect((await GET()).status).toBe(404)
    h.currentSite.mockRejectedValue(new Error('db'))
    expect((await GET()).status).toBe(404)
  })
})
