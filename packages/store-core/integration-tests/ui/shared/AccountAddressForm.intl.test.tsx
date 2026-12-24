import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

// The store's country comes from its region settings; India keeps today's form (AccountAddressForm.test.tsx).
const store = vi.hoisted(() => ({ country: 'DE' }))
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => ({ region: { country: store.country } }) }))

import AccountAddressForm, { type AddressFormData } from '@/components/shared/AccountAddressForm'

function data(overrides: Partial<AddressFormData> = {}): AddressFormData {
  return {
    address_type: 'shipping',
    full_name: '',
    address_line1: '',
    address_line2: '',
    landmark: '',
    city: '',
    state: '',
    postal_code: '',
    country: 'India',
    phone: '',
    is_default: false,
    ...overrides,
  }
}

function setup(formData: AddressFormData) {
  const setFormData = vi.fn()
  const onPincodeChange = vi.fn()
  render(
    <AccountAddressForm
      formData={formData}
      setFormData={setFormData}
      editing={false}
      isSaving={false}
      pinLookupState="idle"
      localities={[]}
      onPincodeChange={onPincodeChange}
      onSubmit={vi.fn(e => e.preventDefault())}
      onCancel={vi.fn()}
    />
  )
  return { setFormData, onPincodeChange }
}

beforeEach(() => {
  store.country = 'DE'
})

describe('AccountAddressForm outside India', () => {
  it('starts a new address in the store country, with that country fields', () => {
    const { setFormData } = setup(data())
    expect(setFormData).toHaveBeenCalledWith(expect.objectContaining({ country_code: 'DE', country: 'Germany' }))
    expect(screen.getByLabelText('Country *')).toHaveValue('DE')
    expect(screen.getByLabelText('Postal code *')).toBeInTheDocument()
    expect(screen.getByLabelText('City *')).toBeInTheDocument()
    expect(screen.queryByLabelText('PIN Code *')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('State *')).not.toBeInTheDocument()
  })

  it('flags a postcode the country would not take once the field is left', () => {
    setup(data({ country_code: 'DE', country: 'Germany', postal_code: '1011' }))
    const postcode = screen.getByLabelText('Postal code *')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    fireEvent.blur(postcode)
    expect(screen.getByRole('alert')).toHaveTextContent('Check the format, for example 10115')
    expect(postcode).toHaveAttribute('aria-invalid', 'true')
  })

  it('offers US states as a list and asks for a ZIP code', () => {
    store.country = 'US'
    setup(data({ country_code: 'US', country: 'United States' }))
    expect(screen.getByLabelText('ZIP code *')).toBeInTheDocument()
    expect(screen.getByLabelText('State *').tagName).toBe('SELECT')
    expect(screen.getByRole('option', { name: 'California' })).toBeInTheDocument()
  })

  it('clears the region and postcode when the country changes', () => {
    const { setFormData, onPincodeChange } = setup(data({ country_code: 'DE', country: 'Germany', city: 'Berlin', postal_code: '10115' }))
    fireEvent.change(screen.getByLabelText('Country *'), { target: { value: 'GB' } })
    expect(onPincodeChange).toHaveBeenCalledWith('')
    expect(setFormData).toHaveBeenLastCalledWith(
      expect.objectContaining({ country_code: 'GB', country: 'United Kingdom', city: 'Berlin', state: '', postal_code: '' })
    )
  })

  it("picks the number's country and keeps it as E.164, with no +91", () => {
    const { setFormData } = setup(data())
    expect(screen.queryByText('+91')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Country code')).toHaveValue('DE')
    fireEvent.change(screen.getByLabelText('Phone Number *'), { target: { value: '+49 (151) 234-5678x' } })
    expect(setFormData).toHaveBeenLastCalledWith(expect.objectContaining({ phone: '+491512345678' }))
    fireEvent.change(screen.getByLabelText('Country code'), { target: { value: 'GB' } })
    expect(setFormData).toHaveBeenLastCalledWith(expect.objectContaining({ phone: '+441512345678' }))
  })

  it('checks the phone by its digits, not by an Indian length', () => {
    setup(data({ phone: '+49 1512345678' }))
    expect(screen.queryByText('Enter a valid phone number')).not.toBeInTheDocument()
    expect(screen.queryByText('Enter a valid 10-digit mobile number')).not.toBeInTheDocument()
  })

  it('flags a phone too short to dial', () => {
    setup(data({ phone: '+49 15' }))
    expect(screen.getByText('Enter a valid phone number')).toBeInTheDocument()
  })

  it('keeps an Indian store on the Indian form, untouched', () => {
    store.country = 'IN'
    const { setFormData } = setup(data())
    expect(setFormData).not.toHaveBeenCalled()
    expect(screen.queryByLabelText('Country *')).not.toBeInTheDocument()
    expect(screen.getByLabelText('PIN Code *')).toBeInTheDocument()
  })
})
