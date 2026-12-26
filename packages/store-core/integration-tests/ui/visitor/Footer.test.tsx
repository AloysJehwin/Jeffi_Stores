import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'

let cfg: any
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => cfg }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/i18n/LanguageSwitcher', () => ({ default: ({ tone }: any) => <div data-testid="language" data-tone={tone} /> }))
vi.mock('@/components/visitor/CookieConsentBanner', () => ({ CookieSettingsLink: () => <button>Cookie settings</button> }))
vi.mock('@/components/visitor/site/PhotoCredits', () => ({
  default: ({ credits }: any) => (credits?.length ? <p>credits:{credits.length}</p> : null),
}))

import Footer from '@/components/visitor/Footer'

describe('Footer', () => {
  beforeEach(() => {
    cfg = {
      identity: { name: 'Halo Audio', email: 'hi@halo.test', logoUrl: null },
      storefront: { metaTagline: 'Sound, sorted' },
      chrome: undefined,
      flags: { poweredBy: false },
      slug: 'halo',
      ecomOrigin: 'https://ecom.test',
    }
  })

  it('links back to ecom with the store slug when the plan shows it', () => {
    cfg.flags = { poweredBy: true }
    render(<Footer />)
    const a = document.querySelector('a[href^="https://ecom.test"]')!
    expect(a.getAttribute('href')).toContain('ref=halo&utm_source=jeffi_store&utm_medium=powered_by&utm_campaign=halo')
    expect(a).toHaveAttribute('rel', 'nofollow noopener')
  })

  it('shows brand initials, tagline, contact email, default link columns and the copyright', () => {
    render(<Footer />)
    expect(screen.getByText('HA')).toBeInTheDocument()
    expect(screen.getByText('Halo Audio')).toBeInTheDocument()
    expect(screen.getByText('Sound, sorted')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'hi@halo.test' })).toHaveAttribute('href', 'mailto:hi@halo.test')
    expect(screen.getAllByRole('navigation').length).toBeGreaterThan(0)
    expect(screen.getByText(new RegExp(`© ${new Date().getFullYear()} Halo Audio`))).toBeInTheDocument()
    expect(screen.queryByText('Cookie settings')).not.toBeInTheDocument()
    // The language choice sits in the brand block, beside the name and email.
    const language = screen.getByTestId('language')
    expect(language).toHaveAttribute('data-tone', 'bar')
    expect(language.parentElement).toContainElement(screen.getByText('Halo Audio'))
  })

  it("gives the foot's own links a finger's room on phones, the withdrawal button among them", () => {
    cfg.region = { country: 'DE', isIndia: false }
    render(<Footer />)
    const links = within(screen.getByRole('link', { name: 'Accessibility' }).parentElement!).getAllByRole('link')
    expect(links).toHaveLength(3)
    for (const a of links) expect(a.className).toContain('max-md:hit-44')
  })

  it('uses the logo image and omits email/tagline when absent', () => {
    cfg.identity = { name: 'Halo Audio', email: '', logoUrl: '/logo.png' }
    cfg.storefront = {}
    const { container } = render(<Footer />)
    expect(container.querySelector('img[src="/logo.png"]')).not.toBeNull()
    expect(screen.queryByText('HA')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /@/ })).not.toBeInTheDocument()
  })

  it('renders Site Builder columns, a custom note, and cookie settings only in the last column', () => {
    cfg.chrome = {
      footer: {
        note: 'Made in India',
        columns: [
          { title: 'Shop', links: [{ href: '/products', label: 'All products' }] },
          { title: 'Help', links: [{ href: '/faq', label: 'FAQ' }] },
        ],
      },
    }
    render(<Footer cookieConsent photoCredits={[{} as any]} />)
    expect(screen.getByText('Made in India')).toBeInTheDocument()
    const shop = screen.getByRole('navigation', { name: 'Shop' })
    expect(within(shop).getByRole('link', { name: 'All products' })).toHaveAttribute('href', '/products')
    expect(within(shop).queryByText('Cookie settings')).not.toBeInTheDocument()
    expect(within(screen.getByRole('navigation', { name: 'Help' })).getByText('Cookie settings')).toBeInTheDocument()
    expect(screen.getByText('credits:1')).toBeInTheDocument()
  })
})
