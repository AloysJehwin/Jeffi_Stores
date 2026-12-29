import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import HeroStart from '@controller/app/(ecom)/ecom/(home)/HeroStart'
import StorePreview from '@controller/app/(ecom)/ecom/(home)/StorePreview'
import Proof from '@controller/app/(ecom)/ecom/(home)/Proof'
import { formatPlatformMoney } from '@/hooks/usePlatformMoney'

const FACTS = 'Plans from ₹499/mo incl. GST'

describe('HeroStart', () => {
  it('starts with one field and one button, as a plain form to sign-up', () => {
    const { container } = render(<HeroStart facts={FACTS} abroad={false} />)
    const form = container.querySelector('form')!
    expect(form.getAttribute('action')).toBe('/signup')
    expect(form.getAttribute('method')).toBe('get')
    const field = screen.getByLabelText('Your shop’s name')
    expect(field.getAttribute('name')).toBe('name')
    expect(screen.getByRole('button', { name: 'Start your store' }).getAttribute('type')).toBe('submit')
    expect(screen.getByText(FACTS)).toBeTruthy()
    expect(screen.queryByText('Now open outside India')).toBeNull()
    // On a phone the headline is a size smaller, so the field and the button sit in the first screen.
    expect(screen.getByRole('heading', { level: 1 }).className).toMatch(/(^| )text-4xl( |$)/)
  })

  it('draws the store under the name being typed', () => {
    render(<HeroStart facts={FACTS} abroad={false} />)
    expect(screen.getByRole('img', { name: 'A preview of Your Shop, the store you would get' })).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Your shop’s name'), { target: { value: 'Café Asha' } })
    expect(screen.getByRole('img', { name: 'A preview of Café Asha, the store you would get' })).toBeTruthy()
    expect(screen.getByText('cafe-asha.jeffistores.in')).toBeTruthy()
  })

  it('says it is open abroad when it is', () => {
    render(<HeroStart facts={FACTS} abroad />)
    expect(screen.getByText('Now open outside India')).toBeTruthy()
  })
})

describe('StorePreview', () => {
  it('shows the sample shop until a name is typed', () => {
    render(<StorePreview name="  " />)
    expect(screen.getByText('Your Shop')).toBeTruthy()
    expect(screen.getByText('yourshop.jeffistores.in')).toBeTruthy()
    expect(screen.getByText('Y')).toBeTruthy()
  })

  it('takes any script for the name, its first letter as the mark', () => {
    render(<StorePreview name="आशा हैंडलूम्स" />)
    expect(screen.getByText('आशा हैंडलूम्स').getAttribute('dir')).toBe('auto')
    // No Latin letters to make an address of: the sample one stays.
    expect(screen.getByText('yourshop.jeffistores.in')).toBeTruthy()
    expect(screen.getByText('आ')).toBeTruthy()
  })

  it('prices the shelf in the platform money and shows an order coming in', () => {
    render(<StorePreview name="Asha" />)
    expect(screen.getByText('Clay mug')).toBeTruthy()
    expect(screen.getAllByText(formatPlatformMoney(549)).length).toBeGreaterThan(0)
    expect(screen.getByText('New order #1042')).toBeTruthy()
    expect(screen.getByText(`Clay mug · ${formatPlatformMoney(549)}`)).toBeTruthy()
    expect(screen.getByText('Paid')).toBeTruthy()
  })
})

describe('Proof', () => {
  it('names only what a visitor can check', () => {
    render(<Proof storeUrl="https://example.com" languages={9} />)
    const shop = screen.getByRole('link', { name: 'Visit the shop' })
    expect(shop.getAttribute('href')).toBe('https://example.com')
    expect(shop.getAttribute('target')).toBe('_blank')
    expect(screen.getByText('9 languages')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Open the demo' }).getAttribute('href')).toBe('#demo-stage')
  })

  it('says one language in the singular', () => {
    render(<Proof storeUrl="https://example.com" languages={1} />)
    expect(screen.getByText('1 language')).toBeTruthy()
  })
})
