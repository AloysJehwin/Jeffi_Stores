// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

// The live site's home-screen icon: drawn for a live site on its host, 404 for a draft, a paused or suspended site, or an unknown host.

const h = vi.hoisted(() => ({ currentSite: vi.fn(), markImage: vi.fn() }))
vi.mock('@showcase/lib/site', () => ({ currentSite: h.currentSite }))
vi.mock('@/lib/showcase/preview-token', () => ({ checkShowcasePreviewToken: vi.fn() }))
vi.mock('@/lib/showcase/store', () => ({ getShowcaseById: vi.fn() }))
vi.mock('@showcase/lib/mark-image', () => ({ markImage: h.markImage }))

import { GET } from '@showcase/app/mark.png/route'

const SITE = { id: 's-1', status: 'live', workspaceSuspended: false }

describe('GET /mark.png', () => {
  beforeEach(() => {
    h.currentSite.mockResolvedValue(SITE)
    h.markImage.mockReset().mockReturnValue(new Response('png'))
  })

  it('draws the icon for a live site', async () => {
    expect((await GET()).status).toBe(200)
    expect(h.markImage).toHaveBeenCalledWith(SITE, 'public, max-age=3600, s-maxage=3600')
  })

  it.each([{ status: 'draft' }, { status: 'paused' }, { workspaceSuspended: true }])('404s when the site is not served live (%o)', async over => {
    h.currentSite.mockResolvedValue({ ...SITE, ...over })
    expect((await GET()).status).toBe(404)
  })

  it('404s on an unknown host', async () => {
    h.currentSite.mockRejectedValue(new Error('no site'))
    expect((await GET()).status).toBe(404)
  })
})
