import { describe, it, expect, vi, beforeEach } from 'vitest'

const http = vi.hoisted(() => ({ json: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn(), withTransaction: vi.fn() }))
vi.mock('@/lib/marketplace/http', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/marketplace/http')>()), marketplaceJson: http.json }))

import { flipkartAdapter } from '@/lib/marketplace/flipkart'

const adapter = flipkartAdapter({ mode: 'sandbox', fields: { location_id: 'LOC1' }, endpoints: {} })
const live = (over = {}) => ({
  product_id: 'FSN1', listing_status: 'ACTIVE', price: { mrp: 200, selling_price: 150 }, tax: { hsn: '8204', tax_code: 'GST_18' },
  locations: [{ id: 'LOC1', status: 'ENABLED', inventory: 9 }], packages: [{ name: 'A' }], ...over,
})

beforeEach(() => {
  http.json.mockReset()
})

describe('Flipkart listings taken off sale', () => {
  it('sets them inactive with no stock and keeps the rest as it is on Flipkart', async () => {
    http.json.mockImplementation(async ({ url }: { url: string }) => (url.endsWith('/update') ? { A: { status: 'SUCCESS' } } : { available: { A: live() } }))
    expect(await adapter.deactivateListings!(['A'])).toEqual([{ sku: 'A', ok: true, error: undefined }])
    const { body } = http.json.mock.calls.find(c => c[0].url.endsWith('/update'))![0]
    expect(body.A).toMatchObject({
      product_id: 'FSN1', listing_status: 'INACTIVE', price: { mrp: 200, selling_price: 150 }, tax: { hsn: '8204', tax_code: 'GST_18' },
      locations: [{ id: 'LOC1', status: 'ENABLED', inventory: 0 }], packages: [{ name: 'A' }],
    })
  })

  it('leaves alone what is inactive or not there, and passes a refusal on', async () => {
    http.json.mockImplementation(async ({ url }: { url: string }) =>
      url.endsWith('/update') ? { C: { status: 'FAILURE', errors: [{ description: 'Listing blocked' }] } } : { available: { A: live({ listing_status: 'INACTIVE' }), C: live() } }
    )
    expect(await adapter.deactivateListings!(['A', 'B', 'C'])).toEqual([
      { sku: 'A', ok: true, error: undefined },
      { sku: 'B', ok: true, error: undefined },
      { sku: 'C', ok: false, error: 'Listing blocked' },
    ])
    expect(Object.keys(http.json.mock.calls.find(c => c[0].url.endsWith('/update'))![0].body)).toEqual(['C'])
  })
})
