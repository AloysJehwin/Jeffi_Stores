import { describe, it, expect, vi, beforeEach } from 'vitest'
import { cleanup, render, screen, fireEvent } from '@testing-library/react'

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
  const onSubmit = vi.fn(e => e.preventDefault())
  render(
    <AccountAddressForm
      formData={formData}
      setFormData={setFormData}
      editing={false}
      isSaving={false}
      pinLookupState="idle"
      localities={[]}
      onPincodeChange={onPincodeChange}
      onSubmit={onSubmit}
      onCancel={vi.fn()}
    />
  )
  return { setFormData, onPincodeChange, onSubmit }
}
const choice = (name: string) => screen.getByRole('combobox', { name })
const find = (text: string) => fireEvent.change(screen.getByRole('searchbox'), { target: { value: text } })

beforeEach(() => {
  store.country = 'DE'
})

describe('AccountAddressForm outside India', () => {
  it('starts a new address in the store country, with that country fields', () => {
    const { setFormData } = setup(data())
    expect(setFormData).toHaveBeenCalledWith(expect.objectContaining({ country_code: 'DE', country: 'Germany' }))
    expect(screen.getByLabelText('Country *')).toHaveTextContent('Germany')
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
    fireEvent.click(choice('State *'))
    expect(screen.getByRole('option', { name: 'California' })).toBeInTheDocument()
    find('tx')
    expect(screen.getAllByRole('option')[0]).toHaveTextContent('Texas')
  })

  it('is not sent before a state is chosen', () => {
    store.country = 'US'
    const filled = data({
      country_code: 'US', country: 'United States', full_name: 'A Buyer', phone: '+15125550100', address_line1: '1 Main Street', city: 'Austin', postal_code: '73301',
    })
    const { onSubmit } = setup(filled)
    fireEvent.click(screen.getByRole('button', { name: 'Save Address' }))
    expect(onSubmit).not.toHaveBeenCalled()
    expect(choice('State *')).toHaveFocus()
    expect(choice('State *')).toHaveAccessibleDescription('This field is required')
    cleanup()
    const complete = setup({ ...filled, state: 'Texas' })
    fireEvent.click(screen.getByRole('button', { name: 'Save Address' }))
    expect(complete.onSubmit).toHaveBeenCalledTimes(1)
  })

  it('takes the country and the state the browser fills in, by name or code', () => {
    store.country = 'US'
    const { setFormData } = setup(data({ country_code: 'US', country: 'United States' }))
    const fill = (name: string, value: string) => fireEvent.change(document.querySelector(`input[autocomplete="${name}"]`)!, { target: { value } })
    fill('address-level1', 'CA')
    expect(setFormData).toHaveBeenLastCalledWith(expect.objectContaining({ state: 'California' }))
    fill('country', 'uk')
    expect(setFormData).toHaveBeenLastCalledWith(expect.objectContaining({ country_code: 'GB', state: '' }))
  })

  it('clears the region and postcode when the country changes', () => {
    const { setFormData, onPincodeChange } = setup(data({ country_code: 'DE', country: 'Germany', city: 'Berlin', postal_code: '10115' }))
    fireEvent.click(choice('Country *'))
    find('uk')
    fireEvent.click(screen.getByRole('option', { name: 'United Kingdom' }))
    expect(onPincodeChange).toHaveBeenCalledWith('')
    expect(setFormData).toHaveBeenLastCalledWith(
      expect.objectContaining({ country_code: 'GB', country: 'United Kingdom', city: 'Berlin', state: '', postal_code: '' })
    )
  })

  it('keeps them when the same country is chosen or filled in again', () => {
    const { setFormData, onPincodeChange } = setup(data({ country_code: 'DE', country: 'Germany', city: 'Berlin', postal_code: '10115' }))
    setFormData.mockClear()
    fireEvent.click(choice('Country *'))
    fireEvent.click(screen.getByRole('option', { name: 'Germany' }))
    fireEvent.change(document.querySelector('input[autocomplete="country"]')!, { target: { value: 'Germany' } })
    expect(onPincodeChange).not.toHaveBeenCalled()
    expect(setFormData).not.toHaveBeenCalled()
  })

  it("picks the number's country and keeps it as E.164, with no +91", () => {
    const { setFormData } = setup(data())
    expect(screen.queryByText('+91')).not.toBeInTheDocument()
    expect(choice('Country code')).toHaveTextContent('Germany +49')
    fireEvent.change(screen.getByLabelText('Phone Number *'), { target: { value: '+49 (151) 234-5678x' } })
    expect(setFormData).toHaveBeenLastCalledWith(expect.objectContaining({ phone: '+491512345678' }))
    fireEvent.click(choice('Country code'))
    fireEvent.click(screen.getByRole('option', { name: 'United Kingdom +44' }))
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
