import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

import ContactFields from '@controller/app/(ecom)/ecom/_domains/ContactFields'
import { EMPTY_CONTACT, type DomainContact } from '@controller/app/(ecom)/ecom/_domains/types'

describe('ContactFields', () => {
  it('for a store abroad lays out a German contact: the country, a postal code and no state', () => {
    const onChange = vi.fn()
    const value: DomainContact = { ...EMPTY_CONTACT, countryCode: 'DE' }
    render(<ContactFields value={value} onChange={onChange} abroad />)
    expect(screen.getByLabelText('Country')).toHaveTextContent('Germany')
    expect(screen.queryByLabelText('State')).toBeNull()
    expect(screen.getByLabelText('Postal code')).toHaveAttribute('placeholder', '10115')
    fireEvent.change(screen.getByLabelText('Postal code'), { target: { value: '10115' } })
    expect(onChange).toHaveBeenCalledWith({ ...value, zipCode: '10115' })
    fireEvent.focus(screen.getByLabelText('Phone'))
    expect(onChange).toHaveBeenCalledWith({ ...value, phoneNumber: '+49' })
    expect(screen.getByText('With the country code, like +49 1512 3456789.')).toBeInTheDocument()
  })

  it('asks an American contact for the state and ZIP code', () => {
    render(<ContactFields value={{ ...EMPTY_CONTACT, countryCode: 'US' }} onChange={() => {}} abroad />)
    expect(screen.getByLabelText('State')).toBeInTheDocument()
    expect(screen.getByLabelText('ZIP code')).toBeInTheDocument()
  })

  it('in India keeps the state, the PIN code and India as the country', () => {
    render(<ContactFields value={EMPTY_CONTACT} onChange={() => {}} />)
    expect(screen.getByLabelText('State')).toBeInTheDocument()
    expect(screen.getByLabelText('PIN code')).toBeInTheDocument()
    expect(screen.getByLabelText('Country')).toHaveValue('India')
    expect(screen.getByLabelText('Phone')).toHaveAttribute('placeholder', '+91.9876543210')
  })
})
