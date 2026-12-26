// The product's page writes the words the form offers, not the stored codes ("flat_poly_auto", "new", "standard").
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('@/components/admin/UnitsManager', () => ({ default: () => null }))
vi.mock('@admin/app/(admin)/admin/products/[id]/view/_components/SubscriptionDetails', () => ({ SubscriptionDetails: () => null }))

import { DetailSections } from '@admin/app/(admin)/admin/products/[id]/view/_components/DetailSections'

describe('the product page details', () => {
  it('names package type, condition and shipping class in words, and an unknown code as it is', () => {
    render(<DetailSections p={{ id: 'p1', condition: 'open_box', package_type: 'flat_poly_auto', shipping_class: 'cold_chain' }} variants={[]} />)
    expect(screen.getByText('Open Box')).toBeInTheDocument()
    expect(screen.getByText('Flat Poly (auto)')).toBeInTheDocument()
    expect(screen.getByText('Cold Chain')).toBeInTheDocument()
    for (const code of ['open_box', 'flat_poly_auto', 'cold_chain']) expect(screen.queryByText(code)).toBeNull()
  })

  it('keeps a code it has no word for', () => {
    render(<DetailSections p={{ id: 'p1', package_type: 'pallet' }} variants={[]} />)
    expect(screen.getByText('pallet')).toBeInTheDocument()
  })
})
