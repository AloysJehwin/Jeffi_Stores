import { describe, it, expect } from 'vitest'
import { useState } from 'react'
import { render, screen, fireEvent } from '@testing-library/react'

import IntlBusinessStep from '@controller/app/(ecom)/ecom/onboard/IntlBusinessStep'
import { initialKyb, prefillBusiness, type KybState } from '@controller/app/(ecom)/ecom/onboard/kyb'
import { prefillIntl } from '@controller/app/(ecom)/ecom/onboard/kyb-intl'

function Step({ country }: { country: string }) {
  const [value, setValue] = useState<KybState>(() => initialKyb({}))
  return (
    <IntlBusinessStep country={country} value={value} onChange={setValue} renderDoc={(docType, label) => <div data-testid={`doc-${docType}`}>{label}</div>} />
  )
}

describe('IntlBusinessStep', () => {
  it('asks a German business for its VAT number and checks the prefix once the field is left', () => {
    render(<Step country="DE" />)
    const vat = screen.getByLabelText('VAT number')
    fireEvent.change(vat, { target: { value: 'fr12345678901' } })
    fireEvent.blur(vat)
    expect(screen.getByText('A VAT number from this country starts with DE.')).toBeInTheDocument()
    expect(screen.queryByText(/PAN/)).toBeNull()
  })

  it('asks for the photo ID, the proof of address and, if registered, the registration certificate', () => {
    render(<Step country="DE" />)
    expect(screen.getByTestId('doc-photo_id')).toHaveTextContent('Photo ID (passport, national ID card or driving licence)')
    expect(screen.getByTestId('doc-address_proof')).toHaveTextContent('Proof of address')
    expect(screen.getByTestId('doc-business_reg')).toHaveTextContent('Business registration certificate or register extract')
  })

  it('keeps the tax ID optional in the US', () => {
    render(<Step country="US" />)
    expect(screen.getByLabelText(/Tax ID/)).toBeInTheDocument()
    expect(screen.getByText('The business’s tax number, if it has one.')).toBeInTheDocument()
  })

  it("starts from the Store step's whole address, in India's way only in India", () => {
    const from = (address: { address: string; city: string; state: string; pincode: string } | null) =>
      prefillBusiness(initialKyb({}), { storeName: 'Werkbank Berlin', ownerName: 'Greta Muster', address })
    const berlin = { address: 'Invalidenstraße 117', city: 'Berlin', state: '', pincode: '10115' }
    const singapore = { address: '1 Orchard Road', city: 'Singapore', state: '', pincode: '238823' }
    expect(prefillIntl(from(null), berlin)).toMatchObject({ tradeName: 'Werkbank Berlin', signatoryName: 'Greta Muster', addrState: '', intlKyb: { line1: 'Invalidenstraße 117', city: 'Berlin', region: '', postcode: '10115' } })
    expect(prefillIntl(from(null), singapore).intlKyb).toMatchObject({ region: '', postcode: '238823' })
    expect(from({ address: '12 MG Road', city: 'Coimbatore', state: '', pincode: '641001' })).toMatchObject({ addrLine: '12 MG Road', addrState: 'Tamil Nadu', addrPin: '641001' })
  })
})
