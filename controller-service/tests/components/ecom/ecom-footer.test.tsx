import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('server-only', () => ({}))
vi.mock('next/navigation', () => ({ usePathname: () => '/help' }))
vi.mock('@/lib/catalog/site-controls', () => ({ getStoreIdentity: async () => null }))
vi.mock('@controller/app/(ecom)/ecom/_visitor/Visitor', () => ({ EcomCookieSettings: () => null }))

import EcomFooter from '@controller/app/(ecom)/ecom/EcomFooter'

describe('EcomFooter', () => {
  it('keeps what left the top bar: help, the APIs, tools and partners', async () => {
    render(await EcomFooter())
    const product = screen.getByRole('navigation', { name: 'Product' })
    const href = (name: string) => product.querySelector(`a[href="${name}"]`)?.textContent
    expect(href('/help')).toBe('Help')
    expect(href('/#apis')).toBe('APIs')
    expect(href('/tools')).toBe('Free tools')
    expect(href('/partners')).toBe('Partners')
    expect(screen.getByRole('link', { name: 'support@jeffistores.in' }).getAttribute('href')).toBe('mailto:support@jeffistores.in')
  })

  it('carries the language, opening upwards', async () => {
    const { container } = render(await EcomFooter())
    expect(container.querySelector('a[hreflang="ta"]')?.getAttribute('href')).toBe('/ta/help')
    expect(container.querySelector('a[hreflang="ta"]')?.closest('ul')?.className).toContain('bottom-full')
  })

  it('opens the language list into the page: from the start on phones, from the end where the button ends the row', async () => {
    const { container } = render(await EcomFooter())
    const list = container.querySelector('a[hreflang="ta"]')!.closest('ul')!.className.split(/\s+/)
    expect(list).toEqual(expect.arrayContaining(['start-0', 'sm:start-auto', 'sm:end-0']))
    // Logical sides only, so Arabic mirrors.
    expect(list.some(c => /(^|:)(left|right)-/.test(c))).toBe(false)
    const row = container.querySelector('details')!.parentElement!
    expect(row.className.split(/\s+/)).toEqual(expect.arrayContaining(['flex-wrap', 'sm:flex-nowrap', 'justify-between']))
    // Below sm the copyright takes the whole line, so the button always sits on its own line at the start.
    expect(row.querySelector('p')!.className.split(/\s+/)).toContain('max-sm:basis-full')
  })
})
