import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('next/link', () => ({
  default: ({ href, children, prefetch: _p, ...r }: any) => (
    <a href={href} {...r}>
      {children}
    </a>
  ),
}))
vi.mock('@/contexts/AdminHostContext', () => ({ useAdminHost: () => null }))
// The popup itself is lazy-loaded; a stub shows which product it was opened for.
vi.mock('next/dynamic', () => ({
  default: () =>
    function Stub({ product, onClose }: any) {
      return (
        <div role="dialog" aria-label={`Preview ${product.name}`}>
          <button onClick={onClose}>Close</button>
        </div>
      )
    },
}))

import { ProductLink, ProductPreviewProvider } from '@/components/admin/product-preview/ProductPreview'

describe('ProductLink', () => {
  it('is a plain link to the product outside the admin shell', () => {
    render(<ProductLink productId="p1" name="Mug">Mug</ProductLink>)
    const link = screen.getByRole('link', { name: 'Mug' })
    expect(link).toHaveAttribute('href', '/admin/products/p1')
    expect(fireEvent.click(link)).toBe(true)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('opens the popup on a plain click and closes it', () => {
    render(
      <ProductPreviewProvider>
        <ProductLink productId="p1" name="Mug" sku="MUG-1">
          Mug
        </ProductLink>
      </ProductPreviewProvider>
    )
    expect(fireEvent.click(screen.getByRole('link', { name: 'Mug' }))).toBe(false)
    expect(screen.getByRole('dialog', { name: 'Preview Mug' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('leaves a Cmd/Ctrl click to the browser (new tab)', () => {
    render(
      <ProductPreviewProvider>
        <ProductLink productId="p1" name="Mug">
          Mug
        </ProductLink>
      </ProductPreviewProvider>
    )
    expect(fireEvent.click(screen.getByRole('link', { name: 'Mug' }), { metaKey: true })).toBe(true)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
