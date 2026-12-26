import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ToastProvider } from '@/contexts/ToastContext'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))

import AdFreeCard from '@controller/app/(ecom)/ecom/dashboard/billing/AdFreeCard'
import MessagingAddonCard from '@controller/app/(ecom)/ecom/dashboard/billing/MessagingAddonCard'
import type { AdFreeState } from '@controller/lib/ecom/ad-free-state'
import type { MessagingAddonState } from '@controller/lib/ecom/messaging-addon-state'

const until = '2027-03-01T06:00:00.000Z'
const adFree = (over: Partial<AdFreeState> = {}): AdFreeState => ({ active: true, until, priceInr: 299, requested: false, lineStatus: 'trial', endsAt: null, checkoutUrl: null, ...over })
const messaging = (over: Partial<MessagingAddonState> = {}): MessagingAddonState =>
  ({ tier: 'both', active: true, until, priceInr: 499, requested: false, lineStatus: 'trial', endsAt: null, checkoutUrl: null, entitlement: { sms: 'ok', whatsapp: 'ok' }, ...over }) as MessagingAddonState
const card = (el: React.ReactNode) => render(<ToastProvider>{el}</ToastProvider>)

describe('add-on cards with a platform coupon', () => {
  it('ad-free: free with the coupon until a day, with the button to keep it afterwards', () => {
    card(<AdFreeCard tenantSlug="acme" initial={adFree({ coupon: { code: 'ADS', freeUntil: until, monthsLeft: 0 } })} />)
    expect(screen.getByText(/^Free with coupon ADS until .*2027$/)).toBeInTheDocument()
    expect(screen.getByTitle('Add to subscription · ₹299/month')).toBeInTheDocument()
  })

  it('ad-free on the bill: the coupon\u2019s next charges beside the price', () => {
    card(<AdFreeCard tenantSlug="acme" initial={adFree({ lineStatus: 'active', coupon: { code: 'ADS', freeUntil: null, monthsLeft: 2 } })} />)
    expect(screen.getByText('On your subscription · ₹299/month.')).toBeInTheDocument()
    expect(screen.getByText('Free with coupon ADS for your next 2 charges')).toBeInTheDocument()
  })

  it('ad-free without a coupon is as before', () => {
    card(<AdFreeCard tenantSlug="acme" initial={adFree()} />)
    expect(screen.getByText('On your subscription · ₹299/month.')).toBeInTheDocument()
    expect(screen.queryByText(/coupon/i)).toBeNull()
    expect(screen.queryByTitle('Add to subscription · ₹299/month')).toBeNull()
  })

  it('SMS & WhatsApp: free with the coupon until a day, with the button to keep it afterwards', () => {
    card(<MessagingAddonCard tenantSlug="acme" initial={messaging({ coupon: { code: 'TALK', freeUntil: until, monthsLeft: 0 } })} />)
    expect(screen.getByText(/^Free with coupon TALK until .*2027$/)).toBeInTheDocument()
    expect(screen.getByTitle('Add to subscription · ₹499/month')).toBeInTheDocument()
    expect(screen.queryByText('On your subscription · ₹499/month.')).toBeNull()
  })

  it('SMS & WhatsApp without a coupon is as before', () => {
    card(<MessagingAddonCard tenantSlug="acme" initial={messaging()} />)
    expect(screen.getByText('On your subscription · ₹499/month.')).toBeInTheDocument()
    expect(screen.queryByText(/coupon/i)).toBeNull()
  })
})
