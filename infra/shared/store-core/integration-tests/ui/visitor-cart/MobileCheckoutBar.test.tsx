import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'

// MobileCheckoutBar shows a fixed bottom bar on phones (matchMedia) while the in-page summary (watchId)
// is off-screen (IntersectionObserver). We mock useCompare and stub both browser APIs so we can drive each
// branch deterministically.

const useCompare = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/CompareContext', () => ({
  useCompare: () => useCompare(),
}))

import MobileCheckoutBar, { TotalBarRow } from '@/components/visitor/cart/MobileCheckoutBar'

// matchMedia(matches) controls the phone branch.
function stubMatchMedia(matches: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      matches,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
  )
}

// IntersectionObserver that immediately reports the given intersecting state.
function stubIO(intersecting: boolean) {
  class IO {
    cb: (entries: { isIntersecting: boolean }[]) => void
    constructor(cb: (entries: { isIntersecting: boolean }[]) => void) {
      this.cb = cb
    }
    observe() {
      this.cb([{ isIntersecting: intersecting }])
    }
    disconnect() {}
  }
  vi.stubGlobal('IntersectionObserver', IO as unknown as typeof IntersectionObserver)
}

beforeEach(() => {
  useCompare.mockReturnValue({ compareList: [] })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('MobileCheckoutBar', () => {
  it('renders nothing on desktop (matchMedia does not match the phone query)', () => {
    stubMatchMedia(false)
    const { container } = render(
      <MobileCheckoutBar label="Total" amount="₹500.00" watchId="summary">
        <button>Pay</button>
      </MobileCheckoutBar>
    )
    expect(container).toBeEmptyDOMElement()
  })

  it('renders the bar on a phone when the in-page summary is off-screen', () => {
    stubMatchMedia(true)
    stubIO(false)
    // No #summary element -> the effect falls back to summaryInView=false, which also shows the bar.
    render(
      <MobileCheckoutBar label="Order total" amount="₹500.00" watchId="summary">
        <button>Pay now</button>
      </MobileCheckoutBar>
    )
    const region = screen.getByRole('region', { name: 'Order total' })
    expect(region).toBeInTheDocument()
    expect(screen.getByText('₹500.00')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Pay now' })).toBeInTheDocument()
  })

  it('hides the bar on a phone while the watched summary is in view', () => {
    stubMatchMedia(true)
    stubIO(true)
    document.body.innerHTML = '<div id="summary"></div>'
    const { container } = render(
      <MobileCheckoutBar label="Order total" amount="₹500.00" watchId="summary">
        <button>Pay</button>
      </MobileCheckoutBar>
    )
    expect(container).toBeEmptyDOMElement()
    document.body.innerHTML = ''
  })

  it('lifts above the CompareBar when two or more products are queued for compare', () => {
    stubMatchMedia(true)
    stubIO(false)
    useCompare.mockReturnValue({ compareList: [{ id: 'a' }, { id: 'b' }] })
    render(
      <MobileCheckoutBar label="Total" amount="₹500.00" watchId="summary">
        <button>Pay</button>
      </MobileCheckoutBar>
    )
    expect(screen.getByRole('region', { name: 'Order total' })).toHaveClass('bottom-[73px]')
  })

  it('keeps the amount whole on a narrow phone: the label gives way and the button may wrap', () => {
    stubMatchMedia(true)
    stubIO(false)
    render(
      <MobileCheckoutBar label="Total (12 items)" amount="₹12,34,567.00" watchId="summary">
        <button>Zum Bezahlen an der Kasse anmelden</button>
      </MobileCheckoutBar>
    )
    const amount = screen.getByText('₹12,34,567.00')
    expect(amount).toHaveClass('whitespace-nowrap')
    expect(amount).not.toHaveClass('truncate')
    // The column is never narrower than the amount; the label adds no width of its own and is cut instead.
    expect(amount.parentElement).not.toHaveClass('min-w-0')
    expect(screen.getByText('Total (12 items)')).toHaveClass('w-0', 'min-w-full', 'truncate')
  })

  it('lends the same row to bars of their own', () => {
    render(
      <TotalBarRow label="Order total" amount="₹500.00">
        <button>Pay</button>
      </TotalBarRow>
    )
    expect(screen.getByText('₹500.00')).toHaveClass('whitespace-nowrap')
    // Inside a designed page every box may shrink to nothing (GUARD_CSS); this one keeps the amount's width.
    expect(screen.getByText('₹500.00').parentElement).toHaveClass('min-w-max')
    expect(screen.getByText('Order total')).toHaveClass('w-0', 'min-w-full')
    expect(screen.getByRole('button', { name: 'Pay' })).toBeInTheDocument()
  })
})
