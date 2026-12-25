import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

let pathname = '/'
let cfg: any
vi.mock('next/navigation', () => ({ usePathname: () => pathname, useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }) }))
vi.mock('next/link', () => ({ default: ({ href, children, onNavigate: _onNavigate, prefetch: _prefetch, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/contexts/StoreConfigContext', () => ({ StoreConfigProvider: ({ children }: any) => children, useStoreConfig: () => cfg }))
vi.mock('@/contexts/ThemeContext', () => ({ ThemeProvider: ({ children }: any) => children }))
vi.mock('@/contexts/AuthContext', () => ({ AuthProvider: ({ children }: any) => children }))
vi.mock('@/contexts/CartContext', () => ({ CartProvider: ({ children }: any) => children }))
vi.mock('@/contexts/FlyToCartContext', () => ({ FlyToCartProvider: ({ children }: any) => children }))
vi.mock('@/contexts/WishlistContext', () => ({ WishlistProvider: ({ children }: any) => children }))
vi.mock('@/contexts/ToastContext', () => ({ ToastProvider: ({ children }: any) => children }))
vi.mock('@/contexts/ConfirmContext', () => ({ ConfirmProvider: ({ children }: any) => children }))
vi.mock('@/contexts/CompareContext', () => ({ CompareProvider: ({ children }: any) => children }))
vi.mock('@/components/visitor/Header', () => ({ default: () => <header data-testid="store-header" /> }))
vi.mock('@/components/visitor/PageTracker', () => ({ default: () => null }))
vi.mock('@/components/visitor/CompareBar', () => ({ default: () => null }))
vi.mock('@/components/visitor/AnnouncementBar', () => ({ default: () => null }))
vi.mock('@/components/PolicyConsentGate', () => ({ default: () => null }))
vi.mock('@/components/NumberInputWheelGuard', () => ({ default: () => null }))
vi.mock('@/components/i18n/PreferredLocaleSync', () => ({ default: () => null }))
vi.mock('@/components/i18n/LanguageSwitcher', () => ({ default: () => <div data-testid="language-switcher" /> }))
vi.mock('@/components/visitor/CookieConsentBanner', () => ({ default: () => null, CookieSettingsLink: () => <button>Cookie settings</button> }))

import ConditionalLayout from '@/components/ConditionalLayout'
import PoweredByLine from '@/components/visitor/PoweredByLine'

const themed = { header: <header data-testid="theme-header" />, footer: <footer data-testid="theme-footer">Theme footer</footer>, announcement: null }
const links = () => Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href^="https://ecom.test"]'))

beforeEach(() => {
  pathname = '/'
  cfg = {
    identity: { name: 'Halo Audio', email: '', logoUrl: null },
    storefront: { metaTagline: '' },
    chrome: undefined,
    flags: { poweredBy: true },
    slug: 'halo',
    ecomOrigin: 'https://ecom.test',
  }
})

describe('PoweredByLine', () => {
  it('links to ecom with the store credit, nofollow, in a new tab', () => {
    render(<PoweredByLine />)
    const a = screen.getByRole('link', { name: /Made with Jeffi Commerce/ })
    expect(a).toHaveAttribute('href', 'https://ecom.test/?ref=halo&utm_source=jeffi_store&utm_medium=powered_by&utm_campaign=halo')
    expect(a).toHaveAttribute('rel', 'nofollow noopener')
    expect(a).toHaveAttribute('target', '_blank')
  })

  it('credits the flagship when the host has no store slug', () => {
    cfg.slug = null
    render(<PoweredByLine />)
    expect(links()[0].getAttribute('href')).toContain('?ref=flagship&')
  })

  it('renders nothing when the plan or the store hides it', () => {
    cfg.flags = { poweredBy: false }
    const { container } = render(<PoweredByLine />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('ConditionalLayout with the powered-by line', () => {
  it('shows once under a theme or AI-written footer, after it', () => {
    render(
      <ConditionalLayout codeChrome={themed}>
        <p>page</p>
      </ConditionalLayout>
    )
    const all = links()
    expect(all).toHaveLength(1)
    expect(all[0].getAttribute('href')).toContain('?ref=halo&')
    expect(all[0]).toHaveAttribute('rel', 'nofollow noopener')
    const footer = screen.getByTestId('theme-footer')
    expect(footer.contains(all[0])).toBe(false)
    expect(footer.compareDocumentPosition(all[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('is absent under a theme footer when the store hides it', () => {
    cfg.flags = { poweredBy: false }
    render(
      <ConditionalLayout codeChrome={themed}>
        <p>page</p>
      </ConditionalLayout>
    )
    expect(screen.getByTestId('theme-footer')).toBeInTheDocument()
    expect(links()).toHaveLength(0)
  })

  it('shows once with the built-in footer, inside its strip', () => {
    render(
      <ConditionalLayout>
        <p>page</p>
      </ConditionalLayout>
    )
    const all = links()
    expect(all).toHaveLength(1)
    expect(all[0].closest('[data-footer-strip]')).not.toBeNull()
  })

  it('shows once when only the header is AI-written (the built-in footer stays)', () => {
    render(
      <ConditionalLayout codeChrome={{ ...themed, footer: null }}>
        <p>page</p>
      </ConditionalLayout>
    )
    expect(links()).toHaveLength(1)
  })

  it('stays off the chrome-less pages that carry no footer', () => {
    pathname = '/admin/orders'
    render(
      <ConditionalLayout codeChrome={themed}>
        <p>admin</p>
      </ConditionalLayout>
    )
    expect(screen.getByText('admin')).toBeInTheDocument()
    expect(links()).toHaveLength(0)
  })
})

describe('ConditionalLayout with the language choice', () => {
  it('stands once under a designed footer, after it', () => {
    render(
      <ConditionalLayout codeChrome={themed}>
        <p>page</p>
      </ConditionalLayout>
    )
    const switchers = screen.getAllByTestId('language-switcher')
    expect(switchers).toHaveLength(1)
    const footer = screen.getByTestId('theme-footer')
    expect(footer.contains(switchers[0])).toBe(false)
    expect(footer.compareDocumentPosition(switchers[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('stands once with the built-in footer, inside its strip', () => {
    render(
      <ConditionalLayout>
        <p>page</p>
      </ConditionalLayout>
    )
    const switchers = screen.getAllByTestId('language-switcher')
    expect(switchers).toHaveLength(1)
    expect(switchers[0].closest('[data-footer-strip]')).not.toBeNull()
  })
})
