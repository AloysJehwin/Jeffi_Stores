import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import EbayCategories from '@/components/admin/marketplace/EbayCategories'
import { res, routeFetch, bodyOf } from './marketplace-kit'

vi.mock('@/contexts/ToastContext', () => ({ useToastOptional: () => ({ showToast: vi.fn() }), useToast: () => ({ showToast: vi.fn() }) }))

const CAT = '0b6d9d3e-7c1e-4a0c-9d55-111111111111'
const rows = [
  { categoryId: CAT, categoryName: 'Shirts', example: 'Cotton shirt', products: 3, site: 'EBAY_US', choice: { ebayCategoryId: '57991', ebayCategoryName: 'Casual Button-Down Shirts', aspects: [], condition: 'NEW' } },
  { categoryId: CAT, categoryName: 'Shirts', example: 'Cotton shirt', products: 3, site: 'EBAY_DE', choice: null },
]

describe('eBay categories', () => {
  it("lists each store category per site, finds eBay's suggestions and keeps the one staff pick", async () => {
    const fetch = routeFetch([
      [/categories\?site=EBAY_DE&q=Shirts/, res({ suggestions: [{ id: '57991', name: 'Freizeithemden', path: ['Herrenmode'] }] })],
      [/categories$/, (_u: string, init?: RequestInit) => (init?.method === 'POST' ? res({ choice: { ebayCategoryId: '57991', ebayCategoryName: 'Freizeithemden', aspects: [], condition: 'NEW' } }) : res({ rows }))],
    ])
    render(<EbayCategories canWrite />)
    expect(await screen.findByText('Casual Button-Down Shirts')).toBeInTheDocument()
    expect(screen.getByText('Shirts · eBay Germany')).toBeInTheDocument()
    expect(screen.getByText('Not chosen yet: products of this category are not listed on this site.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Find eBay's category/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Herrenmode › Freizeithemden' }))
    await waitFor(() => expect(screen.getByText('Freizeithemden')).toBeInTheDocument())
    expect(bodyOf(fetch, /categories$/, 1)).toEqual({ categoryId: CAT, site: 'EBAY_DE', ebayCategoryId: '57991', ebayCategoryName: 'Freizeithemden' })
  })

  it('reads only without write access, and says when no product is chosen yet', async () => {
    routeFetch([[/categories$/, res({ rows: [] })]])
    render(<EbayCategories canWrite={false} />)
    expect(await screen.findByText('Choose products for eBay first: their categories appear here.')).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
  })
})
