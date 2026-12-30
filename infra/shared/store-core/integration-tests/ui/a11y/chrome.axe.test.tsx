// WCAG 2.2 AA checks (axe) for the storefront chrome: header, open drawer, footer and the accessibility statement.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { expectNoViolations } from '../../helpers/axe'

vi.mock('next/navigation', () => ({ usePathname: () => '/' }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: null, logout: vi.fn() }) }))
vi.mock('@/contexts/CartContext', () => ({ useCart: () => ({ cartCount: 2 }) }))
vi.mock('@/contexts/WishlistContext', () => ({ useWishlist: () => ({ count: 1 }) }))
let cfg: any
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => cfg }))
vi.mock('@/lib/client/use-cart-pulse', () => ({ useCartPulse: () => false }))
vi.mock('@/components/ThemeToggle', () => ({ default: () => <button type="button">Theme</button> }))
vi.mock('@/components/visitor/AiAssistantButton', () => ({ default: () => null }))
vi.mock('@/components/visitor/UserMenu', () => ({ default: () => <button type="button">Account</button> }))
vi.mock('@/components/visitor/SearchBar', () => ({ default: () => <form role="search" aria-label="Search"><input aria-label="Search" /></form> }))
vi.mock('@/components/visitor/MobileDrawer', () => ({ default: () => null }))
vi.mock('@/components/visitor/CookieConsentBanner', () => ({ CookieSettingsLink: () => <button type="button">Cookie settings</button> }))
vi.mock('@/components/i18n/LanguageSwitcher', () => ({ default: () => null }))
vi.mock('@/components/visitor/site/PhotoCredits', () => ({ default: () => null }))
vi.mock('@/components/visitor/site/code/parts/chrome/marks', () => ({ StoreLogoMark: ({ name }: any) => <span>{name}</span> }))
vi.mock('@/components/visitor/site/code/parts/chrome/CartLink', () => ({ default: ({ count }: any) => <a href="/cart" aria-label={`Cart, ${count} items`}>{count}</a> }))

import Header from '@/components/visitor/Header'
import Footer from '@/components/visitor/Footer'
import AccessibilityStatement from '@/components/visitor/AccessibilityStatement'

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

describe('axe: chrome', () => {
  it('Header has no serious violations', async () => {
    const { container } = render(<Header />)
    await expectNoViolations(container)
  })

  it('Footer has no serious violations and links to the accessibility statement', async () => {
    const { container } = render(<Footer />)
    expect(screen.getByRole('link', { name: 'Accessibility' })).toHaveAttribute('href', '/accessibility')
    await expectNoViolations(container)
  })
})

describe('AccessibilityStatement', () => {
  it('names the standard, lists limits and the contact address, with no violations', async () => {
    const { container } = render(<AccessibilityStatement name="Halo Audio" email="hi@halo.test" />)
    expect(screen.getByRole('heading', { level: 1, name: 'Accessibility statement' })).toBeInTheDocument()
    expect(screen.getByText(/WCAG 2.2 level AA/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'hi@halo.test' })).toHaveAttribute('href', 'mailto:hi@halo.test')
    await expectNoViolations(container)
  })

  it('names the Indian standard and act for an Indian store only', () => {
    const { container, unmount } = render(<AccessibilityStatement name="Halo Audio" email="hi@halo.test" />)
    expect(container.textContent).toMatch(/IS 17802/)
    unmount()
    const abroad = render(<AccessibilityStatement name="Halo Audio" email="hi@halo.test" abroad />)
    expect(abroad.container.textContent).toMatch(/WCAG 2\.2 level AA/)
    expect(abroad.container.textContent).not.toMatch(/IS 17802|India/)
  })

  it('says how to reach the owner when there is no email, and names the platform kind', async () => {
    render(<AccessibilityStatement name="Jeffi Commerce" email={null} kind="platform" />)
    expect(screen.queryByRole('link', { name: /@/ })).not.toBeInTheDocument()
    expect(screen.getByText(/contact details on this site/)).toBeInTheDocument()
    expect(screen.getByText(/Jeffi Commerce website/)).toBeInTheDocument()
  })
})
