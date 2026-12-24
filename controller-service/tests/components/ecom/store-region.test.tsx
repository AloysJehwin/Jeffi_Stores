import { afterEach, describe, it, expect } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { INDIA_REGION } from '@jeffi/i18n'
import { StoreRegionProvider, useStoreCurrency, useStoreZone } from '@controller/components/ecom/StoreRegion'
import { showcaseDay } from '@controller/app/(ecom)/ecom/dashboard/showcase/hosting-text'

const Region = () => (
  <>
    <span data-testid="zone">{useStoreZone()}</span>
    <span data-testid="currency">{useStoreCurrency()}</span>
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
})

describe('showcaseDay', () => {
  it("reads hosting dates on Jeffi's Indian time and a site's own dates on the store's clock", () => {
    expect(showcaseDay('2026-10-04T20:00:00Z', 'en')).toBe('5 Oct 2026')
    expect(showcaseDay('2026-10-04T20:00:00Z', 'en', 'America/New_York')).toBe('4 Oct 2026')
  })
})
