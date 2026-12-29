// The product's page writes the words the form offers, not the stored codes ("flat_poly_auto", "new", "standard").
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('@admin/app/(admin)/admin/products/[id]/view/_components/SubscriptionDetails', () => ({ SubscriptionDetails: () => null }))
vi.mock('@/components/admin/barcodes/ProductBarcodesCard', () => ({ default: () => null }))

import { DetailSections } from '@admin/app/(admin)/admin/products/[id]/view/_components/DetailSections'
import { ProductSummary } from '@admin/app/(admin)/admin/products/[id]/view/_components/ProductSummary'

const p = { id: 'p1', condition: 'open_box', package_type: 'flat_poly_auto', shipping_class: 'cold_chain' }

describe('the product page details', () => {
  it('names package type, condition and shipping class in words, and an unknown code as it is', () => {
    render(
      <>
        <ProductSummary p={p} />
        <DetailSections p={p} variants={[]} />
      </>
    )
    fireEvent.click(screen.getByRole('button', { name: 'Shipping' }))
    expect(screen.getByText('Open Box')).toBeInTheDocument()
    expect(screen.getByText('Flat Poly (auto)')).toBeInTheDocument()
    expect(screen.getByText('Cold Chain')).toBeInTheDocument()
    for (const code of ['open_box', 'flat_poly_auto', 'cold_chain']) expect(screen.queryByText(code)).toBeNull()
  })

  it('keeps a code it has no word for', () => {
    render(<DetailSections p={{ id: 'p1', package_type: 'pallet' }} variants={[]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Shipping' }))
    expect(screen.getByText('pallet')).toBeInTheDocument()
  })
})
