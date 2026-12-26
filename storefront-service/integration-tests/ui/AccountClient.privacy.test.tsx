import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'

// A store abroad links "Your data & privacy" and edits the phone with a country picker; India's page stays as it was.
const store = vi.hoisted(() => ({ region: undefined as any }))
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => ({ flags: {}, region: store.region }) }))
const auth = { user: { id: 'u1', firstName: 'Asha', lastName: 'Rao', email: 'asha@example.test', phone: '+919876543210', avatarUrl: null, dateOfBirth: null, createdAt: '2025-01-10T10:00:00Z' }, isLoading: false, logout: vi.fn(), refreshUser: vi.fn() }
const router = { push: vi.fn(), replace: vi.fn() }
let nobody: { user: null; isLoading: boolean; unsure: boolean } | null = null
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => nobody ?? auth }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }))
vi.mock('@/components/i18n/LocaleRouting', () => ({ useLocaleRouter: () => router }))
vi.mock('@/components/i18n/LocaleLink', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/i18n/PreferredLanguageField', () => ({ default: () => null }))
vi.mock('@/components/visitor/AccountMobileHeader', () => ({ AccountMobileTabBar: () => null }))
vi.mock('@/components/visitor/account/BuyAgainRow', () => ({ default: () => null }))
vi.mock('@/components/visitor/PhoneVerifyModal', () => ({ default: () => null }))
vi.mock('@/components/ui/DatePicker', () => ({ default: ({ showFormat }: any) => (showFormat ? <p>how a date is written</p> : null) }))
vi.mock('@/hooks/useStoreFlags', () => ({ useStoreFlag: () => false }))
vi.mock('@/components/admin/kit/skeleton', () => ({ Sk: () => null }))
vi.mock('@/components/visitor/skeletons/account', () => ({ AccountHomeSkeleton: () => <p>skeleton</p>, DefaultAddressSkeleton: () => null, RecentOrderRowSkeleton: () => null }))

import AccountClient from '@storefront/app/(storefront)/account/(home)/AccountClient'

const dashboard = { stats: { total_orders: 0, total_spent: 0, active_orders: 0 }, recentOrders: [], wishlistCount: 0, defaultAddress: null }

describe('account home data link and phone field by region', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ ok: true, json: async () => (String(url).includes('/api/user/dashboard') ? dashboard : { history: [] }) })))
  })

  it('an Indian store shows no data link and keeps the +91 field', async () => {
    store.region = INDIA_REGION
    auth.user.phone = '+919876543210'
    render(<AccountClient />)
    expect(screen.queryByRole('link', { name: 'Your data & privacy' })).not.toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }))
    expect(screen.getByText('+91')).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Country code' })).not.toBeInTheDocument()
  })

  it('a German store links the data page and picks the phone’s country', async () => {
    store.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    auth.user.phone = '+4930123456'
    render(<AccountClient />)
    expect(screen.getByRole('link', { name: 'Your data & privacy' })).toHaveAttribute('href', '/account/privacy')
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }))
    const country = screen.getByRole('combobox', { name: 'Country code' }) as HTMLSelectElement
    expect(country.value).toBe('DE')
    expect(screen.getByDisplayValue('30123456')).toBeInTheDocument()
    expect(screen.getByText('how a date is written')).toBeInTheDocument()
    expect(screen.queryByText('+91')).not.toBeInTheDocument()
  })
})

describe('account home without a known user', () => {
  beforeEach(() => {
    store.region = INDIA_REGION
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))
  })
  afterEach(() => {
    nobody = null
  })

  it('shows its skeleton while nobody can say who is signed in', () => {
    nobody = { user: null, isLoading: true, unsure: true }
    render(<AccountClient />)
    expect(screen.getByText('skeleton')).toBeInTheDocument()
    expect(router.push).not.toHaveBeenCalled()
  })

  it('sends a signed-out visitor to sign in', () => {
    nobody = { user: null, isLoading: false, unsure: false }
    const { container } = render(<AccountClient />)
    expect(container).toBeEmptyDOMElement()
    expect(router.push).toHaveBeenCalledWith('/login?redirect=/account')
  })
})
