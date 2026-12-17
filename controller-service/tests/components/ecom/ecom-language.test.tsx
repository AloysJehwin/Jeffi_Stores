import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

const m = vi.hoisted(() => ({ locale: 'hi', pathname: '/hi/pricing' }))
vi.mock('next-intl', () => ({ useLocale: () => m.locale, useTranslations: () => (key: string) => key }))
vi.mock('next/navigation', () => ({ usePathname: () => m.pathname }))

import EcomLanguage from '@controller/app/(ecom)/ecom/EcomLanguage'
import EcomLink from '@controller/app/(ecom)/ecom/EcomLink'

describe('EcomLanguage', () => {
  it('links the same page in every language', () => {
    const { container } = render(<EcomLanguage />)
    const link = (code: string) => container.querySelector(`a[hreflang="${code}"]`)!
    expect(link('en').getAttribute('href')).toBe('/pricing')
    expect(link('ta').getAttribute('href')).toBe('/ta/pricing')
    expect(link('hi').getAttribute('aria-current')).toBe('true')
  })

  it('stays away from pages that have no languages', () => {
    m.pathname = '/dashboard'
    const { container } = render(<EcomLanguage />)
    expect(container.innerHTML).toBe('')
    m.pathname = '/hi/pricing'
  })
})

describe('EcomLink', () => {
  it('keeps the language on public pages only', () => {
    render(<><EcomLink href="/signup">up</EcomLink><EcomLink href="/dashboard">console</EcomLink></>)
    expect(screen.getByText('up').getAttribute('href')).toBe('/hi/signup')
    expect(screen.getByText('console').getAttribute('href')).toBe('/dashboard')
  })
})
