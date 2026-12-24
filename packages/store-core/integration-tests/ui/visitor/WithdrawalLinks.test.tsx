import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

let cfg: any
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => cfg }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/i18n/LanguageSwitcher', () => ({ default: () => <div data-testid="language" /> }))
vi.mock('@/components/visitor/CookieConsentBanner', () => ({ CookieSettingsLink: () => <button>Cookie settings</button> }))
vi.mock('@/components/visitor/site/PhotoCredits', () => ({ default: () => null }))

import WithdrawalLinks from '@/components/visitor/WithdrawalLinks'
import Footer from '@/components/visitor/Footer'

// The withdrawal button and the legal notice: at the foot of a store in Europe's pages, nowhere else.

const region = (country: string) => ({ country, isIndia: country === 'IN' })

describe('WithdrawalLinks', () => {
  beforeEach(() => {
    cfg = { region: region('DE') }
  })

  it('a German store links the withdrawal page and the legal notice', () => {
    render(<WithdrawalLinks linkClassName="foot" />)
    const withdraw = screen.getByRole('link', { name: 'Withdraw from contract here' })
    expect(withdraw).toHaveAttribute('href', '/withdrawal')
    expect(withdraw).toHaveClass('foot')
    expect(screen.getByRole('link', { name: 'Legal notice' })).toHaveAttribute('href', '/legal/legal-notice')
  })

  it.each(['IN', 'US'])('a store in %s shows neither', country => {
    cfg = { region: region(country) }
    const { container } = render(<WithdrawalLinks />)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows nothing before the region is known', () => {
    cfg = {}
    const { container } = render(<WithdrawalLinks />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('Footer of a store in Europe', () => {
  const base = {
    identity: { name: 'Brezel Haus', email: 'hallo@brezel.example', logoUrl: null },
    storefront: {},
    chrome: undefined,
    flags: { poweredBy: false },
    slug: 'brezel',
    ecomOrigin: 'https://ecom.test',
  }

  it('carries the withdrawal button and the legal notice at its foot', () => {
    cfg = { ...base, region: region('DE') }
    render(<Footer />)
    expect(screen.getByRole('link', { name: 'Withdraw from contract here' })).toHaveAttribute('href', '/withdrawal')
    expect(screen.getByRole('link', { name: 'Legal notice' })).toHaveAttribute('href', '/legal/legal-notice')
  })

  it('an Indian store’s footer has no withdrawal button', () => {
    cfg = { ...base, region: region('IN') }
    render(<Footer />)
    expect(screen.queryByRole('link', { name: 'Withdraw from contract here' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Legal notice' })).not.toBeInTheDocument()
  })
})
