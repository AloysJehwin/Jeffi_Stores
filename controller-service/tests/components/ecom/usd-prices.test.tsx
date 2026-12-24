import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

import { Usd, UsdPrices, UsdSwitch } from '@controller/app/(ecom)/ecom/pricing/UsdPrices'

const realOptions = Intl.DateTimeFormat.prototype.resolvedOptions
function inZone(timeZone: string) {
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (this: Intl.DateTimeFormat) {
    return { ...realOptions.call(this), timeZone }
  })
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const page = (rate: number | null) => (
  <UsdPrices rate={rate}>
    <UsdSwitch />
    <p>
      2,235
      <Usd inr={2235} />
    </p>
  </UsdPrices>
)

describe('dollar figures on the pricing page', () => {
  it('sit beside the rupee price outside India, and the switch turns them off', () => {
    inZone('Europe/Berlin')
    render(page(88))
    expect(screen.getByText('2,235')).toBeTruthy()
    expect(screen.getByText('≈ $25')).toBeTruthy()
    expect(screen.getByText(/charged in Indian rupees/)).toBeTruthy()
    fireEvent.click(screen.getByRole('switch', { name: 'Show US dollars' }))
    expect(screen.queryByText('≈ $25')).toBeNull()
    expect(screen.getByText('2,235')).toBeTruthy()
  })

  it('are not shown in India', () => {
    inZone('Asia/Kolkata')
    const { container } = render(page(88))
    expect(container.textContent).toBe('2,235')
  })

  it('are not shown without a rate', () => {
    inZone('America/New_York')
    const { container } = render(page(null))
    expect(container.textContent).toBe('2,235')
    expect(screen.queryByRole('switch')).toBeNull()
  })
})
