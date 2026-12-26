import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import PhoneInput, { fitsCountry, typedNational, type PhoneInputProps } from '@/components/shared/PhoneInput'
import { phoneCountry } from '@/lib/shared/phone'

function setup(props: Partial<PhoneInputProps> = {}) {
  const onChange = vi.fn()
  render(
    <>
      <label htmlFor="ph">Phone</label>
      <PhoneInput id="ph" value="" onChange={onChange} countryLabel="Country code" {...props} />
    </>
  )
  return { onChange, input: screen.getByLabelText('Phone') as HTMLInputElement }
}
const type = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } })

describe('PhoneInput', () => {
  it('themes both fields with ui-input', () => {
    const { input } = setup()
    expect(input.className).toMatch(/\bui-input\b/)
    expect(screen.getByRole('combobox', { name: 'Country code' }).className).toMatch(/\bui-input\b/)
  })

  it('is as high on phones as the fields around it (36 px), the country picker too', () => {
    const { input } = setup()
    for (const el of [input, screen.getByRole('combobox', { name: 'Country code' })]) expect(el).toHaveClass('max-md:h-control', 'max-md:py-0')
  })

  it("emits E.164 for the store's country, without its trunk 0", () => {
    const { onChange, input } = setup({ defaultCountry: 'DE' })
    expect(screen.getByRole('combobox', { name: 'Country code' })).toHaveValue('DE')
    type(input, '01512 3456789')
    expect(input).toHaveValue('15123456789')
    expect(onChange).toHaveBeenLastCalledWith('+4915123456789')
  })

  it("takes a pasted number's code off", () => {
    const { onChange, input } = setup({ defaultCountry: 'DE' })
    type(input, '+49 1512 3456789')
    expect(input).toHaveValue('15123456789')
    expect(onChange).toHaveBeenLastCalledWith('+4915123456789')
  })

  it('moves the number to the country picked', () => {
    const { onChange, input } = setup({ defaultCountry: 'DE' })
    type(input, '612345678')
    fireEvent.change(screen.getByRole('combobox', { name: 'Country code' }), { target: { value: 'FR' } })
    expect(onChange).toHaveBeenLastCalledWith('+33612345678')
  })

  it('splits a saved value by its calling code', () => {
    setup({ value: '+447911123456', defaultCountry: 'DE' })
    expect(screen.getByRole('combobox', { name: 'Country code' })).toHaveValue('GB')
    expect(screen.getByLabelText('Phone')).toHaveValue('7911123456')
  })

  it('shows the length error only while the length is wrong', () => {
    const { input } = setup({ defaultCountry: 'DE', lengthError: (c, name) => <p>{`${name} needs ${c.len?.join(' or ')}`}</p> })
    type(input, '151')
    expect(screen.getByText('Germany needs 10 or 11')).toBeInTheDocument()
    expect(input).toHaveAttribute('aria-invalid', 'true')
    type(input, '15123456789')
    expect(screen.queryByText('Germany needs 10 or 11')).not.toBeInTheDocument()
  })

  it('emits an empty value when cleared', () => {
    const { onChange, input } = setup({ defaultCountry: 'DE' })
    type(input, '151')
    type(input, '')
    expect(onChange).toHaveBeenLastCalledWith('')
  })

  it('limits the picker to the countries given', () => {
    setup({ countries: ['IN'] })
    expect(screen.getAllByRole('option')).toHaveLength(1)
  })

  // Node and the browser name a few places differently: the page drawn on the server must be the browser's first one.
  it("names the countries from its own table on the server, in the reader's language once mounted", () => {
    const html = renderToString(<PhoneInput value="" onChange={() => {}} countries={['CD']} countryLabel="Country code" />)
    expect(html).toContain('Democratic Republic of the Congo')
    expect(html).not.toContain('Kinshasa')
    setup({ countries: ['CD'] })
    expect(screen.getByRole('option').textContent).toContain(new Intl.DisplayNames(['en'], { type: 'region' }).of('CD'))
  })

  it('draws the picker it is given in place of the select', () => {
    setup({ defaultCountry: 'IE', picker: ({ value, countries }) => <span>{`${value} of ${countries.length}`}</span> })
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    expect(screen.getByText(/^IE of \d+$/)).toBeInTheDocument()
  })
})

describe('typedNational', () => {
  it("keeps Italy's 0 and drops Hungary's 06", () => {
    expect(typedNational('06 1234 5678', phoneCountry('IT'))).toBe('0612345678')
    expect(typedNational('06 20 123 4567', phoneCountry('HU'))).toBe('201234567')
  })

  it('reads 00 as international', () => {
    expect(typedNational('0049 1512 3456789', phoneCountry('DE'))).toBe('15123456789')
  })

  it("keeps an Indian number that starts with India's code", () => {
    expect(typedNational('9198765432', phoneCountry('IN'))).toBe('9198765432')
    expect(typedNational('919876543210', phoneCountry('IN'))).toBe('9876543210')
  })
})

describe('fitsCountry', () => {
  it('checks a known length, else E.164 bounds', () => {
    expect(fitsCountry(phoneCountry('IE'), '851234567')).toBe(true)
    expect(fitsCountry(phoneCountry('IE'), '85123456')).toBe(false)
    expect(fitsCountry(phoneCountry('PL'), '123456789')).toBe(true)
    expect(fitsCountry(phoneCountry('PL'), '12345')).toBe(false)
  })
})
