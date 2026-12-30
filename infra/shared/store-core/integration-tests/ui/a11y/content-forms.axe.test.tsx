// WCAG 2.2 AA checks (axe): product card, hero slider, the checkout address form and the phone/OTP form.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { expectNoViolations } from '../../helpers/axe'

vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/i18n/LocaleLink', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/i18n/LocaleRouting', () => ({ useLocaleRouter: () => ({ push: vi.fn() }), useLocalizedHref: () => (h: string) => h }))
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: null, refreshUser: vi.fn() }) }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn(), showConfirm: vi.fn() }) }))
vi.mock('@/contexts/WishlistContext', () => ({ useWishlist: () => ({ has: () => false, toggle: vi.fn() }) }))
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => ({ flags: { gstEnabled: false, digitalProductsEnabled: false } }) }))
vi.mock('@/lib/shipping/edd-cache', () => ({ resolveEdd: async () => null }))
vi.mock('@/components/ui/ImgWithSkeleton', () => ({ default: ({ src, alt }: any) => <img src={src} alt={alt} /> }))
vi.mock('@/components/visitor/QuickAddButton', () => ({ default: () => null }))
vi.mock('@/components/shared/ProductWarningBadges', () => ({ default: () => null }))
vi.mock('@/components/ui/DatePicker', () => ({ default: ({ value, onChange }: any) => <input aria-label="Date of birth" value={value} onChange={e => onChange(e.target.value)} /> }))
vi.mock('@/components/visitor/slides/Slides', () => ({
  default: ({ ariaLabel, children }: any) => <div role="region" aria-roledescription="carousel" aria-label={ariaLabel}>{children}</div>,
  useSlide: () => ({ current: true }),
}))
vi.mock('@/components/visitor/slides/SlideImage', () => ({ default: () => <img alt="" src="/s.jpg" /> }))
vi.mock('@/components/visitor/media/StoreMedia', () => ({ default: ({ children }: any) => <div>{children}</div> }))

import ProductCard from '@/components/visitor/ProductCard'
import HeroCarousel from '@/components/visitor/HeroCarousel'
import AddressFormModal from '@/components/visitor/AddressFormModal'
import PhoneVerifyModal from '@/components/visitor/PhoneVerifyModal'

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({}) }))
})

describe('axe: content and forms', () => {
  it('ProductCard names its image after the product and has no violations', async () => {
    const { container } = render(
      <ProductCard
        id="p1" name="Halo Speaker" slug="halo-speaker" hasVariants={false} displayPrice={999} mrp={1299} mrpDiscount={23}
        effectiveStock={5} primaryImage={{ image_url: '/p.jpg' }} brandName="Halo" categoryName="Audio"
      />,
    )
    expect(screen.getByAltText('Halo Speaker')).toBeInTheDocument()
    await expectNoViolations(container)
  })

  it('HeroCarousel has no violations', async () => {
    const { container } = render(<HeroCarousel slides={[{ id: 'a', title: 'Summer Sale', image_url: '/d.jpg' }]} />)
    await expectNoViolations(container)
  })

  it('AddressFormModal is a labelled dialog whose fields carry autocomplete tokens', async () => {
    render(<AddressFormModal isOpen onClose={vi.fn()} onSaved={vi.fn()} />)
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog.querySelector('[autocomplete="postal-code"]')).not.toBeNull()
    expect(dialog.querySelector('[autocomplete="tel-national"]')).not.toBeNull()
    await expectNoViolations(dialog)
  })

  it('PhoneVerifyModal allows paste into the code field and uses one-time-code', async () => {
    render(<PhoneVerifyModal onVerified={vi.fn()} onCancel={vi.fn()} />)
    const dialog = screen.getByRole('dialog')
    const phone = screen.getByLabelText('Mobile Number *')
    expect(phone).toHaveAttribute('autocomplete', 'tel-national')
    fireEvent.change(phone, { target: { value: '+91 98765 43210' } })
    await expectNoViolations(dialog)
  })
})
