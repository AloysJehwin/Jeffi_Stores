import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'

// The identifier hint: India keeps "10-digit number"; a store abroad asks for any phone number.
const store = vi.hoisted(() => ({ region: undefined as any }))
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => ({ identity: { name: 'Halo' }, region: store.region }) }))
const router = { push: vi.fn(), replace: vi.fn() }
vi.mock('next/navigation', () => ({ useRouter: () => router, useSearchParams: () => new URLSearchParams() }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/hooks/useStoreFlags', () => ({ useMessagingChannels: () => ({ sms: true, whatsapp: true }) }))
const auth = { user: null, isLoading: false, login: vi.fn(), googleLoginWithAccessToken: vi.fn(), logout: vi.fn() }
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('@/contexts/CartContext', () => ({ useCart: () => ({ refreshCart: vi.fn() }) }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }))
vi.mock('@/lib/client/google-oauth-popup', () => ({ openGoogleOAuthPopup: vi.fn() }))
vi.mock('@/components/auth/useLeaveTo', () => ({ useLeaveTo: () => ({ leaving: false, go: vi.fn() }) }))
vi.mock('@/components/visitor/PhoneVerifyModal', () => ({ default: () => null }))
vi.mock('@/components/visitor/skeletons/auth', () => ({ StoreAuthSkeleton: () => <div>skeleton</div> }))
vi.mock('@/components/auth/SocialSignInButtons', () => ({ default: ({ children }: any) => <div>{children}</div> }))

import LoginClient from '@storefront/app/(auth)/login/LoginClient'

describe('login identifier hint by store region', () => {
  beforeEach(() => {
    store.region = INDIA_REGION
    vi.stubGlobal('fetch', vi.fn())
  })

  it('an Indian store keeps "10-digit number"', () => {
    render(<LoginClient />)
    expect(screen.getByLabelText('Email or Mobile Number')).toHaveAttribute('placeholder', 'your@email.com or 10-digit number')
  })

  // 260 px at 13 px in the longest language (French), 264 px of room on a phone 360 px wide.
  it('writes the hint smaller on phones, where the longer languages were cut', () => {
    render(<LoginClient />)
    expect(screen.getByLabelText('Email or Mobile Number')).toHaveClass('max-md:placeholder:text-[13px]', 'placeholder-shown:text-ellipsis')
  })

  it('a German store asks for any phone number', () => {
    store.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    render(<LoginClient />)
    expect(screen.getByLabelText('Email or Mobile Number')).toHaveAttribute('placeholder', 'your@email.com or phone number')
  })
})
