import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import StorePreview from '@controller/app/(ecom)/ecom/(home)/StorePreview'
import Proof from '@controller/app/(ecom)/ecom/(home)/Proof'
import { formatPlatformMoney } from '@/hooks/usePlatformMoney'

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
