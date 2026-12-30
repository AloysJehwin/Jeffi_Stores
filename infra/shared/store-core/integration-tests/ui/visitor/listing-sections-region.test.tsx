import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { INDIA_REGION, defaultsForCountry, type StoreRegion } from '@/lib/region/store-region'

// The brand page's site cards in the store's currency and zone; an Indian store's read exactly as before.
let region: StoreRegion = INDIA_REGION
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: async () => region }))
vi.mock('@/components/visitor/home/SectionRenderer', () => ({ default: () => null }))
vi.mock('@/components/admin/kit/infinite', () => ({ ServerPagedItems: () => null }))
vi.mock('@/components/visitor/ProductCard', () => ({ default: () => null }))
vi.mock('@/components/visitor/listing/listing-items', () => ({ renderProductItem: () => null }))
vi.mock('@/components/visitor/site/code/common/SiteCard', () => ({
  SiteCardView: ({ product }: any) => <span>{[product.price.formatted, product.mrp?.formatted, product.prior?.note].join(' | ')}</span>,
}))
vi.mock('@/components/visitor/site/code/parts/product/views', () => ({ rowViews: async () => [], ratingsFor: async () => new Map() }))
vi.mock('@/lib/site/card', () => ({ siteCard: async () => ({ id: 'card' }) }))
vi.mock('@/lib/site/data', async () => ({ money: (await import('@/lib/site/data/format')).money, siteData: () => ({}) }))
vi.mock('@/lib/catalog/homepage-model', () => ({ getPageSections: async () => [], loadSectionData: async () => ({}) }))
vi.mock('@/components/visitor/home/HomeSections', () => ({ HALF_CELL: 'half-cell', HALF_ROW: 'half-row' }))

import ProductCard from '@/components/visitor/ProductCard'
import { withListingSections } from '@/components/visitor/listing/listing-sections'

const GERMANY: StoreRegion = { ...INDIA_REGION, country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
const props = { id: 9, slug: 's', name: 'N', displayPrice: 1299, mrp: 1599, mrpDiscount: 19, effectiveStock: 1, priorPrice: { price: 1099, since: '2026-12-01T20:00:00Z' } }
const opts = { page: 'products', surface: 'store', pageNum: 1, pageSize: 10, total: 1 } as any

async function drawCard() {
  const out = await withListingSections([{ key: '9', node: <ProductCard {...(props as any)} /> }], opts)
  render(<>{out[0].node}</>)
}

describe('brand page site cards by store region', () => {
  beforeEach(() => {
    region = INDIA_REGION
  })

  it('keeps rupees and the Indian date for an Indian store', async () => {
    await drawCard()
    expect(screen.getByText('₹1,299 | ₹1,599 | Lowest price since 2 Dec: ₹1,099')).toBeInTheDocument()
  })

  it("uses euros and Berlin's date for a German store", async () => {
    region = GERMANY
    await drawCard()
    expect(screen.getByText('€1,299 | €1,599 | Lowest price since 1 Dec: €1,099')).toBeInTheDocument()
  })
})
