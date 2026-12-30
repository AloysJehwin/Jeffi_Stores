import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'

const store = vi.hoisted(() => ({ region: undefined as any }))
vi.mock('@/lib/site/card', () => ({ siteCard: async () => null }))
vi.mock('@/components/visitor/site/code/common/SiteCard', () => ({ ProductItem: () => null }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: async () => store.region }))

import { renderPreview } from '@/components/visitor/site/code/parts/product/server'

const ctx = { data: { products: async () => [{ slug: 'drill' }], product: async () => ({ name: 'Drill' }) } } as any

describe('the delivery tiles in the editor', () => {
  it('leave "Genuine products" out in Europe, as the product page does', async () => {
    const tiles = async (country: string) => {
      store.region = country === 'IN' ? INDIA_REGION : { country, isIndia: false, ...defaultsForCountry(country) }
      const { container, unmount } = render(<>{await renderPreview('DeliveryCheck', ctx, {})}</>)
      const grid = container.querySelector('.grid')!
      const seen = [[...grid.children].map(c => c.textContent), grid.className.match(/sm:\S+/)?.[0], !!screen.queryByText('Check')]
      unmount()
      return seen
    }
    const four = ['Delivery', 'Returns', 'Genuine products', 'Secure payment']
    expect(await tiles('IN')).toEqual([four, 'sm:grid-cols-4', true])
    expect(await tiles('US')).toEqual([four, 'sm:grid-cols-4', false])
    expect(await tiles('DE')).toEqual([['Delivery', 'Returns', 'Secure payment'], 'sm:grid-cols-3', false])
  })
})
