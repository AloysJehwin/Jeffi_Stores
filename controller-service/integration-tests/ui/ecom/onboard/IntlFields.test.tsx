import { describe, it, expect, vi } from 'vitest'
import { useState } from 'react'
import { render, screen, fireEvent } from '@testing-library/react'

import { IntlAddressFields, IntlPhoneInput, IntlPlaceFields } from '@controller/app/(ecom)/ecom/onboard/IntlFields'
import type { IntlAddress } from '@controller/lib/kyb/intl'

const EMPTY: IntlAddress = { line1: '', line2: '', city: '', region: '', postcode: '' }

describe('IntlAddressFields', () => {
  it('lays out a German address: street, postcode with its example and city, with no state', () => {
    const onChange = vi.fn()
    render(<IntlAddressFields id="biz" country="DE" value={EMPTY} onChange={onChange} />)
    expect(screen.getByLabelText('Street address')).toBeInTheDocument()
    expect(screen.getByLabelText(/Apartment, suite or building/)).toBeInTheDocument()
    expect(screen.getByLabelText('City')).toBeInTheDocument()
    expect(screen.getByText('For example 10115.')).toBeInTheDocument()
    expect(screen.queryByText('State')).toBeNull()
    fireEvent.change(screen.getByLabelText('Postcode'), { target: { value: '10115' } })
    expect(onChange).toHaveBeenCalledWith({ ...EMPTY, postcode: '10115' })
  })

  it('asks an American address for its state', () => {
    render(<IntlAddressFields id="biz" country="US" value={EMPTY} onChange={() => {}} />)
    expect(screen.getByText('State')).toBeInTheDocument()
  })
})

describe('IntlPlaceFields', () => {
  const NONE = { city: '', state: '', pincode: '' }

  it('asks a German store for its city and postal code, with no state, and checks the postcode', () => {
    const onChange = vi.fn()
    const { rerender } = render(<IntlPlaceFields id="store" country="DE" value={NONE} onChange={onChange} />)
    expect(screen.getByLabelText('City')).toBeInTheDocument()
    expect(screen.queryByText('State')).toBeNull()
    fireEvent.change(screen.getByLabelText('Postal code'), { target: { value: '10115' } })
    expect(onChange).toHaveBeenCalledWith({ pincode: '10115' })
    rerender(<IntlPlaceFields id="store" country="DE" value={{ ...NONE, pincode: '1011' }} onChange={onChange} />)
    expect(screen.getByText('Check the postcode, like 10115.')).toBeInTheDocument()
  })

  it('asks an American store for its state and ZIP code', () => {
    render(<IntlPlaceFields id="store" country="US" value={NONE} onChange={() => {}} />)
    expect(screen.getByText('State')).toBeInTheDocument()
    expect(screen.getByLabelText('ZIP code')).toBeInTheDocument()
  })
})

describe('IntlPhoneInput', () => {
  function Phone() {
    const [value, setValue] = useState('')
    return <IntlPhoneInput id="phone" country="DE" value={value} onChange={setValue} />
  }

  it("starts from the country's calling code and keeps the digits after the plus", () => {
    render(<Phone />)
    const input = screen.getByRole('textbox') as HTMLInputElement
    fireEvent.focus(input)
    expect(input.value).toBe('+49')
    fireEvent.change(input, { target: { value: '+49 (151) 1234-5678' } })
    expect(input.value).toBe('+4915112345678')
  })
})
