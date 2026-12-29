// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import sharp from 'sharp'

vi.mock('server-only', () => ({}))

import { signupRegion } from '@controller/lib/region/tenant-region'
import { previewCatalog } from '@controller/lib/store-preview/catalog'
import { pickLook } from '@controller/lib/store-preview/look'
import type { StorePreview } from '@controller/lib/store-preview/model'
import { pictureProducts, previewPicture } from '@controller/lib/store-preview/picture'

const PHOTO = 'https://dm9rri2wgl1e.cloudfront.net/dev/photo.webp'
const fetchMock = vi.fn<(...a: unknown[]) => Promise<Response>>()

function preview(o: { name?: string; country?: string; theme?: string; photos?: string } = {}): StorePreview {
  const country = o.country ?? 'IN'
  const name = o.name ?? 'Made-up Books'
  const { catalog } = previewCatalog({ name, trade: 'books', region: signupRegion({ country }) })
  if (o.photos) catalog.products.forEach(p => (p.images = [o.photos!]))
  return {
    id: '1', token: 'AAAAAAAAAAAAAAAAAAAAAA', name, trade: 'books', city: 'Madhuranagar', country, language: 'en', look: pickLook({ name, trade: 'books', theme: o.theme }),
    catalog, ownProducts: 0, revision: 1, filling: false, knowsShop: false, expiresAt: '2027-01-31T00:00:00.000Z',
  }
}
const drawn = async (p: StorePreview) => sharp(Buffer.from(await (await previewPicture(p))!.arrayBuffer())).metadata()

describe('previewPicture', () => {
  beforeEach(async () => {
    const webp = await sharp({ create: { width: 40, height: 40, channels: 3, background: '#7b1e3a' } }).webp().toBuffer()
    fetchMock.mockReset().mockImplementation(async () => new Response(new Uint8Array(webp)))
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('draws the shop front in each design, in the size link cards take', async () => {
    for (const theme of ['minimalist.ink', 'glass.mint', 'brutalist.safety-orange']) {
      const m = await drawn(preview({ theme, photos: PHOTO }))
      expect([m.format, m.width, m.height], theme).toEqual(['png', 1200, 630])
    }
    expect(fetchMock.mock.calls.every(c => c[0] === PHOTO)).toBe(true)
  }, 60_000)

  it('still draws when a photo does not come, or the name has letters its font lacks', async () => {
    fetchMock.mockRejectedValue(new Error('down'))
    expect((await drawn(preview({ photos: PHOTO, country: 'DE' }))).width).toBe(1200)
    expect((await drawn(preview({ name: 'ஆனந்த் புத்தகம்' }))).width).toBe(1200)
  }, 60_000)

  it("fetches only from our own media host", async () => {
    await drawn(preview({ photos: 'http://169.254.169.254/latest' }))
    expect(fetchMock).not.toHaveBeenCalled()
  }, 60_000)

  it('is null for a design that is gone', async () => {
    expect(await previewPicture({ ...preview(), look: { theme: 'nowhere.blue' } })).toBeNull()
  })
})

describe('pictureProducts', () => {
  it('takes four, those with a photo first, otherwise as the shop orders them', () => {
    const { catalog } = preview()
    catalog.products[5].images = [PHOTO]
    const [a, b, c] = catalog.products
    expect(pictureProducts(catalog).map(p => p.slug)).toEqual([catalog.products[5].slug, a.slug, b.slug, c.slug])
  })
})
