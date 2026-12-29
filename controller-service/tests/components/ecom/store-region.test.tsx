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
import WorkspaceOverview from '@controller/app/(ecom)/ecom/dashboard/_components/overview/WorkspaceOverview'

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
    const html = renderToStaticMarkup(<StoreOverview {...props} isLive building={false} planName="Basic" balance={0} currency="EUR" addOns={null} locale="en" />)
    expect(html).toContain('30 Dec 2026')
    expect(html).toContain('1 Feb 2027')
    expect(html).not.toContain('31 Jan 2027')
  })

  it('shows the wallet in the currency the Wallet page shows it in', () => {
    const props = {
      tenant: { id: 't-1', slug: 'werkbank', status: 'active', created_at: '2026-12-30T19:00:00Z', billing_interval: 'monthly' },
      region: { country: 'DE', isIndia: false, ...defaultsForCountry('DE') },
      data: { billing: { totals: { gross: 0, tenantShare: 0, commission: 0, fees: 0 }, transactions: [] }, rzpSub: null, monthly: 1180, outcome: null },
      cards: {},
    } as unknown as Pick<React.ComponentProps<typeof StoreOverview>, 'tenant' | 'region' | 'data' | 'cards'>
    const html = renderToStaticMarkup(<StoreOverview {...props} isLive building={false} planName="Basic" balance={12.5} currency="EUR" addOns={null} locale="en" />)
    expect(html).toContain('€12.50')
  })
})

describe('WorkspaceOverview', () => {
  const props = {
    tenant: { id: 't-2', slug: 'atelier', status: 'active', created_at: '2026-12-30T19:00:00Z', store_request: null },
    services: { messaging: { status: 'live' }, documents: { status: 'off' } },
    data: { usage: null, kyb: null },
    cards: {},
  } as unknown as Pick<React.ComponentProps<typeof WorkspaceOverview>, 'tenant' | 'services' | 'data' | 'cards'>

  it('shows the wallet in its own currency on the tile and, for a Showcase workspace, on the billing card', () => {
    const tile = renderToStaticMarkup(<WorkspaceOverview {...props} steps={[]} showcaseOnly={false} balance={12.5} currency="EUR" addOns={null} showcasePrice={null} locale="en" zone="Europe/Berlin" />)
    expect(tile).toContain('€12.50')
    const row = renderToStaticMarkup(<WorkspaceOverview {...props} steps={[]} showcaseOnly balance={-3} currency="EUR" addOns={null} showcasePrice={null} locale="en" zone="Europe/Berlin" />)
    expect(row).toContain('−€3.00')
    expect(row).not.toContain('₹')
  })
})

describe('the wallet on the overview', () => {
  it('reads the top-up step of a new workspace in the currency the Wallet page shows the wallet in', async () => {
    const { workspaceSteps } = await import('@controller/app/(ecom)/ecom/dashboard/_components/overview/GetStarted')
    type Args = Parameters<typeof workspaceSteps>
    const t = ((key: string, values?: Record<string, unknown>) => `${key} ${JSON.stringify(values ?? {})}`) as unknown as Args[0]
    const services = { messaging: { status: 'live' }, documents: { status: 'off' } } as unknown as Args[2]
    const topUp = (balance: number) => workspaceSteps(t, 'en', services, null, balance, 2, 0, false, 'EUR').find(s => s.title.startsWith('overview.steps.topUp.title'))?.detail
    expect(topUp(12.5)).toContain('€12.50')
    expect(topUp(1)).toContain('€1.00')
    expect(topUp(1)).toContain('€2.00')
  })
})
