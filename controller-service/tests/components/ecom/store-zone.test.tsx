import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { INDIA_REGION } from '@jeffi/i18n'
import { StoreZoneProvider, useStoreZone } from '@controller/components/ecom/StoreZone'
import { showcaseDay } from '@controller/app/(ecom)/ecom/dashboard/showcase/hosting-text'

const Zone = () => <span data-testid="zone">{useStoreZone()}</span>

describe('StoreZone', () => {
  it("reads India's zone outside a provider", () => {
    render(<Zone />)
    expect(screen.getByTestId('zone')).toHaveTextContent(INDIA_REGION.timeZone)
  })

  it("gives the store's zone, and India's for a store that names none", () => {
    const { unmount } = render(
      <StoreZoneProvider zone="Europe/Berlin">
        <Zone />
      </StoreZoneProvider>,
    )
    expect(screen.getByTestId('zone')).toHaveTextContent('Europe/Berlin')
    unmount()
    render(
      <StoreZoneProvider zone=" ">
        <Zone />
      </StoreZoneProvider>,
    )
    expect(screen.getByTestId('zone')).toHaveTextContent(INDIA_REGION.timeZone)
  })
})

describe('showcaseDay', () => {
  it("reads hosting dates on Jeffi's Indian time and a site's own dates on the store's clock", () => {
    expect(showcaseDay('2026-10-04T20:00:00Z', 'en')).toBe('5 Oct 2026')
    expect(showcaseDay('2026-10-04T20:00:00Z', 'en', 'America/New_York')).toBe('4 Oct 2026')
  })
})
