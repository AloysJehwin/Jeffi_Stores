// The products list on a phone: a product's card opened, with the units it sells in.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import ProductMobileDetailBody from '@admin/app/(admin)/admin/products/_components/ProductMobileDetailBody'

const row = { id: 'p1', name: 'Bolt', is_active: true, has_variants: false, base_price: 23.6, inventory_quantity: 240, stock_status: 'In Stock', product_images: [] }
const unit = (over: Record<string, unknown> = {}) => ({ variant_id: null, sub_variant_id: null, unit: 'box', factor: '10.000000', dimension: 'count', is_base: true, min_qty: '1.0000', qty_step: '1.0000', rules: [], ...over })
let full: Record<string, unknown> | null
const fetchMock = vi.fn(async (_url: string) => ({ ok: !!full, json: async () => full }))
beforeEach(() => {
  fetchMock.mockClear()
  vi.stubGlobal('fetch', fetchMock)
})
const show = async () => {
  render(<ProductMobileDetailBody product={row} />)
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
}

describe('ProductMobileDetailBody', () => {
  it('says the units under the price, from the product itself', async () => {
    full = { ...row, product_units: [unit()] }
    await show()
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/products/p1')
    expect(await screen.findByText('Box of 10 pieces')).toBeInTheDocument()
    expect(screen.getByText('Selling Units').parentElement).toHaveTextContent('₹236.00 per box · ₹23.60 per piece')
  })

  it('variants in different units: one line', async () => {
    full = { ...row, has_variants: true, product_variants: [{ id: 'a' }, { id: 'b' }], product_units: [unit(), unit({ variant_id: 'b', unit: 'pc', factor: 1 })] }
    await show()
    expect(await screen.findByText('The variants sell in different units')).toBeInTheDocument()
  })

  it('stays as it was for a product sold by the piece, and when the product can\'t be loaded', async () => {
    for (const answer of [{ ...row, product_units: [unit({ unit: 'pc', factor: 1 })] }, null]) {
      full = answer
      fetchMock.mockClear()
      const { unmount } = render(<ProductMobileDetailBody product={row} />)
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
      await new Promise(r => setTimeout(r))
      expect(screen.getByText('Rs. 23.60')).toBeInTheDocument()
      expect(screen.queryByText('Selling Units')).toBeNull()
      unmount()
    }
  })
})
