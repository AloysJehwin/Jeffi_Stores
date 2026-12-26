import { afterEach, describe, it, expect, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { INDIA_REGION, defaultsForCountry } from '@jeffi/i18n'
import { StoreRegionProvider, useIndiaStore, useStoreCountry, useStoreCurrency, useStoreZone } from '@controller/components/ecom/StoreRegion'
import { showcaseDay } from '@controller/app/(ecom)/ecom/dashboard/showcase/hosting-text'

vi.mock('@controller/app/(ecom)/ecom/_ui/motion', () => {
  const Still = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>
  return { Reveal: Still, Stagger: Still, StaggerItem: Still, CountUp: () => null }
})
vi.mock('@controller/app/(ecom)/ecom/dashboard/_components/SetupProgress', () => ({ default: () => null }))
vi.mock('@controller/app/(ecom)/ecom/dashboard/_components/StoreClosed', () => ({ default: () => null }))
vi.mock('@controller/app/(ecom)/ecom/dashboard/_components/overview/ServiceCards', () => ({ default: () => null }))
vi.mock('@controller/app/(ecom)/ecom/onboard/_studio/ReviewSitePreview', () => ({ default: () => null }))

import StoreOverview from '@controller/app/(ecom)/ecom/dashboard/_components/overview/StoreOverview'

const Region = () => (
  <>
    <span data-testid="zone">{useStoreZone()}</span>
    <span data-testid="currency">{useStoreCurrency()}</span>
    <span data-testid="country">{useStoreCountry()}</span>
    <span data-testid="india">{String(useIndiaStore())}</span>
  </>
)

afterEach(cleanup)

describe('StoreRegion', () => {
  it("reads India's zone and currency outside a provider", () => {
    render(<Region />)
    expect(screen.getByTestId('zone').textContent).toBe(INDIA_REGION.timeZone)
    expect(screen.getByTestId('currency').textContent).toBe(INDIA_REGION.currency)
  })

  it("gives the store's zone and currency, and India's for a store that names none", () => {
    const { unmount } = render(
      <StoreRegionProvider zone="Europe/Berlin" currency="eur">
        <Region />
      </StoreRegionProvider>,
    )
    expect(screen.getByTestId('zone').textContent).toBe('Europe/Berlin')
    expect(screen.getByTestId('currency').textContent).toBe('EUR')
    unmount()
    render(
      <StoreRegionProvider zone=" " currency={null}>
        <Region />
      </StoreRegionProvider>,
    )
    expect(screen.getByTestId('zone').textContent).toBe(INDIA_REGION.timeZone)
    expect(screen.getByTestId('currency').textContent).toBe(INDIA_REGION.currency)
  })

  it("knows a store abroad from an Indian one, and reads India's without a country", () => {
    const { unmount } = render(
      <StoreRegionProvider country="de">
        <Region />
      </StoreRegionProvider>,
    )
    expect(screen.getByTestId('country').textContent).toBe('DE')
    expect(screen.getByTestId('india').textContent).toBe('false')
    unmount()
    render(
      <StoreRegionProvider country={null}>
        <Region />
      </StoreRegionProvider>,
    )
    expect(screen.getByTestId('country').textContent).toBe(INDIA_REGION.country)
    expect(screen.getByTestId('india').textContent).toBe('true')
  })
})

describe('showcaseDay', () => {
  it("reads hosting dates on Jeffi's Indian time and a site's own dates on the store's clock", () => {
    expect(showcaseDay('2026-10-04T20:00:00Z', 'en')).toBe('5 Oct 2026')
    expect(showcaseDay('2026-10-04T20:00:00Z', 'en', 'America/New_York')).toBe('4 Oct 2026')
  })
})

describe('StoreOverview', () => {
  it("dates the store on its own clock and the renewal on Indian time, where Razorpay's periods end", () => {
    const props = {
      tenant: { id: 't-1', slug: 'werkbank', status: 'active', created_at: '2026-12-30T19:00:00Z', billing_interval: 'monthly', subscription_status: 'active', razorpay_subscription_id: 'sub_1' },
      region: { country: 'DE', isIndia: false, ...defaultsForCountry('DE') },
      data: { billing: { totals: { gross: 0, tenantShare: 0, commission: 0, fees: 0 }, transactions: [] }, rzpSub: { current_end: Date.UTC(2027, 0, 31, 18, 30) / 1000 }, monthly: 1180, outcome: null },
      cards: {},
    } as unknown as Pick<React.ComponentProps<typeof StoreOverview>, 'tenant' | 'region' | 'data' | 'cards'>
    const html = renderToStaticMarkup(<StoreOverview {...props} isLive building={false} planName="Basic" balance={0} addOns={null} locale="en" />)
    expect(html).toContain('30 Dec 2026')
    expect(html).toContain('1 Feb 2027')
    expect(html).not.toContain('31 Jan 2027')
  })
})
