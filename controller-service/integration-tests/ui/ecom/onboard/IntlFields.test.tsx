import { describe, it, expect, vi } from 'vitest'
import { useState } from 'react'
import { render, screen, fireEvent } from '@testing-library/react'

import { IntlAddressFields, IntlPhoneInput, IntlPlaceFields } from '@controller/app/(ecom)/ecom/onboard/IntlFields'
import { typedPhone } from '@controller/app/(ecom)/ecom/onboard/typed-phone'
import { phoneCountry } from '@/lib/shared/phone'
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

  it('takes a number pasted behind the code, written for home or with its own code', () => {
    render(<Phone />)
    const input = screen.getByRole('textbox') as HTMLInputElement
    const typed = (value: string) => {
      fireEvent.change(input, { target: { value } })
      return input.value
    }
    expect(typed('+49+49 30 23125001')).toBe('+493023125001')
    expect(typed('+49030 23125001')).toBe('+493023125001')
    expect(typed('+490049 30 23125001')).toBe('+493023125001')
    expect(typed('+49 (0)30 23125001')).toBe('+493023125001')
    expect(typed('030 23125001')).toBe('+493023125001')
    expect(typed('49 30 23125001')).toBe('+493023125001')
    expect(typed('+49+31 6 12345678')).toBe('+31612345678')
    // One key at a time.
    for (const key of '0151') typed(input.value === '+31612345678' ? `+49${key}` : `${input.value}${key}`)
    expect(input.value).toBe('+49151')
  })

  it('takes a deleted digit out and nothing else, and the next key in its place', () => {
    render(<Phone />)
    const input = screen.getByRole('textbox') as HTMLInputElement
    for (const value of ['+493023125001', '+49023125001', '+498023125001']) {
      fireEvent.change(input, { target: { value } })
      expect(input.value).toBe(value)
    }
  })

  it('leaves nothing behind when only the code was put in', () => {
    render(<Phone />)
    const input = screen.getByRole('textbox') as HTMLInputElement
    fireEvent.focus(input)
    fireEvent.blur(input)
    expect(input.value).toBe('')
  })
})

describe('typedPhone', () => {
  // Pasted over whatever the field held: nothing, the code alone, another number.
  it.each([
    ['DE', '030 23125001', '+493023125001'],
    ['DE', '(0)30 23125001', '+493023125001'],
    ['DE', '0049 30 23125001', '+493023125001'],
    ['DE', '49 30 23125001', '+493023125001'],
    ['DE', '49 30 1234567', '+49301234567'],
    ['DE', '49 89 123456', '+4989123456'],
    ['DE', '1512 3456789', '+4915123456789'],
    ['DE', '+49 (0)30 23125001', '+493023125001'],
    ['DE', '+49 491 1234567', '+494911234567'],
    ['DE', '919876543210', '+919876543210'],
    ['DE', '+91 98765 43210', '+919876543210'],
    ['DE', '+44 (0)20 7946 0000', '+442079460000'],
    ['DE', '+39 (0)6 12345678', '+390612345678'],
    ['GB', '7400 123456', '+447400123456'],
    ['GB', '44 20 7946 0000', '+442079460000'],
    ['GB', '919876543210', '+919876543210'],
    ['FR', '331234567', '+33331234567'],
    ['FR', '33612345678', '+33612345678'],
    ['NL', '314123456', '+31314123456'],
    ['NL', '31612345678', '+31612345678'],
    ['ES', '612345678', '+34612345678'],
    ['ES', '34612345678', '+34612345678'],
    ['IT', '+39 (0)6 12345678', '+390612345678'],
    ['IT', '06 12345678', '+390612345678'],
    ['IT', '3123456789', '+393123456789'],
    ['IT', '3912345678', '+393912345678'],
    ['IT', '393123456789', '+393123456789'],
    ['SG', '65123456', '+6565123456'],
    ['SG', '6581234567', '+6581234567'],
    ['SG', '919876543210', '+919876543210'],
    ['AE', '4 123 4567', '+97141234567'],
    ['AE', '971501234567', '+971501234567'],
    ['AE', '919876543210', '+919876543210'],
    ['US', '(201) 555-0123', '+12015550123'],
    ['US', '1 201 555 0123', '+12015550123'],
    ['US', '919876543210', '+919876543210'],
    ['AU', '0400 123 456', '+61400123456'],
    ['AU', '61400123456', '+61400123456'],
    ['NZ', '64 3 123 4567', '+6431234567'],
    ['NZ', '64123456', '+6464123456'],
    ['NZ', '64211234567', '+64211234567'],
    ['MY', '60 82 123456', '+6082123456'],
    ['MY', '123456789', '+60123456789'],
    ['AT', '6641234567', '+436641234567'],
    ['AT', '436641234567', '+436641234567'],
    ['AT', '919876543210', '+919876543210'],
    ['NO', '47123456', '+4747123456'],
    ['NO', '4741234567', '+4741234567'],
    ['NO', '41234567', '+4741234567'],
    ['BR', '(11) 91234-5678', '+5511912345678'],
    ['BR', '55 11 91234-5678', '+5511912345678'],
    ['BR', '(55) 99123-4567', '+5555991234567'],
    ['KZ', '701 234 5678', '+77012345678'],
    ['KZ', '7 701 234 5678', '+77012345678'],
    ['CN', '138 1234 5678', '+8613812345678'],
    ['CN', '86 138 1234 5678', '+8613812345678'],
    ['HU', '06 20 123 4567', '+36201234567'],
    // A contact in India at a store abroad.
    ['IN', '9198765432', '+919198765432'],
    ['IN', '91 98765 43210', '+919876543210'],
  ])('%s: %s over everything', (country, text, number) => {
    for (const held of ['', `+${phoneCountry(country).code}`, '+35312345678']) expect(typedPhone(held, text, country)).toBe(number)
  })

  it.each([
    ['DE', '+49 30 23125001', '+493023125001'],
    ['DE', '49 30 23125001', '+493023125001'],
    ['DE', '030 23125001', '+493023125001'],
    ['DE', '(0)30 23125001', '+493023125001'],
    ['DE', '30 23125001', '+493023125001'],
    ['DE', '0049 30 23125001', '+493023125001'],
    ['DE', '+91 98765 43210', '+919876543210'],
    ['DE', '+39 (0)6 12345678', '+390612345678'],
    ['GB', '44 20 7946 0000', '+442079460000'],
    ['GB', '020 7946 0000', '+442079460000'],
    ['US', '1 201 555 0123', '+12015550123'],
    ['IT', '39 06 12345678', '+390612345678'],
    ['IT', '(0)6 12345678', '+390612345678'],
  ])('%s: %s behind the code', (country, text, number) => {
    const start = `+${phoneCountry(country).code}`
    expect(typedPhone(start, start + text, country)).toBe(number)
  })

  const keys = (text: string, country: string, held = `+${phoneCountry(country).code}`) => [...text].reduce((v, key) => typedPhone(v, v + key, country), held)

  it.each([
    ['DE', '03023125001', '+493023125001'],
    ['DE', '3023125001', '+493023125001'],
    ['DE', '4915123456789', '+4915123456789'],
    ['DE', '00442079460000', '+442079460000'],
    ['DE', '+442079460000', '+442079460000'],
    ['GB', '07400123456', '+447400123456'],
    ['NL', '0612345678', '+31612345678'],
    ['IT', '0612345678', '+390612345678'],
    ['IT', '3123456789', '+393123456789'],
    ['US', '2015550123', '+12015550123'],
    ['US', '12015550123', '+12015550123'],
    ['AU', '0400123456', '+61400123456'],
    ['HU', '06201234567', '+36201234567'],
  ])('%s: %s one key at a time', (country, text, number) => {
    expect(keys(text, country)).toBe(number)
  })

  it('starts anew in an emptied field and over a number marked whole', () => {
    expect(keys('+4915123456789', 'DE', '')).toBe('+4915123456789')
    expect(keys('03023125001', 'DE', '')).toBe('+493023125001')
    expect(typedPhone('+493023125000', '0', 'DE')).toBe('+490')
    expect(typedPhone('+493023125001', '', 'DE')).toBe('')
  })

  it.each([
    ['DE', '+493023125001', '+49023125001'],
    ['GB', '+442079460000', '+44079460000'],
    ['AU', '+61400123456', '+6100123456'],
    ['IT', '+393912345678', '+39912345678'],
    ['US', '+12015550123', '+1015550123'],
  ])('%s: the first digit of %s deleted, put back, and typed on', (country, number, rest) => {
    expect(typedPhone(number, rest, country)).toBe(rest)
    expect(typedPhone(rest, number, country)).toBe(number)
    expect(typedPhone(rest, `${rest}5`, country)).toBe(`${rest}5`)
  })

  it('keeps the rest of a number when its "+", its code or a part of it goes', () => {
    expect(typedPhone('+493023125001', '493023125001', 'DE')).toBe('+493023125001')
    expect(typedPhone('+6581234567', '6581234567', 'DE')).toBe('+6581234567')
    expect(typedPhone('+493023125001', '3023125001', 'DE')).toBe('+493023125001')
    expect(typedPhone('+493023125001', '+43023125001', 'DE')).toBe('+43023125001')
    expect(typedPhone('+43023125001', '+433023125001', 'DE')).toBe('+433023125001')
    expect(typedPhone('+493023125001', '+49', 'DE')).toBe('+49')
  })

  it('takes one key inside as it is, and a "+" at the end as a new number', () => {
    expect(typedPhone('+493023125001', '+490023125001', 'DE')).toBe('+490023125001')
    expect(typedPhone('+493023125001', '+49 3023125001', 'DE')).toBe('+493023125001')
    expect(typedPhone('+493023125001', '+49+', 'DE')).toBe('+')
    expect(typedPhone('+49', '+49+', 'DE')).toBe('+')
  })
})
