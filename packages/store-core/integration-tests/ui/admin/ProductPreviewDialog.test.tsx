import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'

vi.mock('next/link', () => ({
  default: ({ href, children, prefetch: _p, ...r }: any) => (
    <a href={href} {...r}>
      {children}
    </a>
  ),
}))
vi.mock('@/contexts/AdminHostContext', () => ({ useAdminHost: () => null }))

import ProductPreviewDialog from '@/components/admin/product-preview/ProductPreviewDialog'

let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }
beforeEach(() => {
  region = undefined
})

const json = (body: unknown, ok = true) => Promise.resolve({ ok, json: async () => body } as Response)

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) =>
      url.startsWith('/api/admin/shelving/stock')
        ? json({ locations: [] })
        : url === '/api/admin/products/p1'
          ? json({ id: 'p1', name: 'Steel mug', sku: 'MUG-1', product_images: [], product_variants: [] })
          : url === '/api/admin/products/p2'
            ? json({ id: 'p2', name: 'Coffee', has_variants: true, base_price: '0.00', variant_min_price: '10.90', product_images: [], product_variants: [] })
            : json({ error: 'Not found' }, false)
    )
  )
})

describe('ProductPreviewDialog', () => {
  it('shows the seed, loads the product and offers Expand to its page', async () => {
    render(<ProductPreviewDialog product={{ id: 'p1', name: 'Mug' }} onClose={() => {}} />)
    expect((await screen.findAllByText('Steel mug')).length).toBeGreaterThan(0)
    expect(fetch).toHaveBeenCalledWith('/api/admin/products/p1')
    expect(screen.getByRole('link', { name: /Expand/ })).toHaveAttribute('href', '/admin/products/p1')
  })

  it('has no base price for a product with options: the lowest one stands above', async () => {
    region = GERMANY
    render(<ProductPreviewDialog product={{ id: 'p2', name: 'Coffee' }} onClose={() => {}} />)
    expect(await screen.findByText('From €10.90')).toBeInTheDocument()
    expect(screen.getByText('Base Price').nextElementSibling).toHaveTextContent('—')
  })

  it('says when the product could not be loaded', async () => {
    render(<ProductPreviewDialog product={{ id: 'gone', name: 'Old mug' }} onClose={() => {}} />)
    await waitFor(() => expect(screen.getByText('This product could not be loaded. It may have been deleted.')).toBeInTheDocument())
  })

  it('renders nothing without a product', () => {
    const { container } = render(<ProductPreviewDialog product={null} onClose={() => {}} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows the HSN code and GST rate in an Indian store only', async () => {
    const { unmount } = render(<ProductPreviewDialog product={{ id: 'p1', name: 'Mug' }} onClose={() => {}} />)
    expect(await screen.findByText(/^HSN/)).toBeInTheDocument()
    unmount()
    region = GERMANY
    render(<ProductPreviewDialog product={{ id: 'p1', name: 'Mug' }} onClose={() => {}} />)
    expect((await screen.findAllByText('Steel mug')).length).toBeGreaterThan(0)
    expect(screen.queryByText(/HSN|GST/)).toBeNull()
  })
})
